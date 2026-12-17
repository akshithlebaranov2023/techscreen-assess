"""End-to-end integration tests for TechScreen Assess API."""

import os
import pytest
from httpx import ASGITransport, AsyncClient

# Ensure isolated test SQLite DB before importing app
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./test_techscreen.db"
os.environ["GEMINI_API_KEY"] = ""
os.environ["GEMINI_API_KEYS"] = ""
os.environ["GEMINI_MODEL"] = "gemini-3-flash-preview"
os.environ["GEMINI_QA_MODEL"] = "gemini-3.5-flash-lite"
os.environ["GEMINI_FALLBACK_MODELS"] = ""
os.environ["ONLINECOMPILER_API_KEY"] = ""

from app.config import get_settings  # noqa: E402

get_settings.cache_clear()

from app.database import AsyncSessionLocal, init_db  # noqa: E402
from app.main import app, seed_initial_data  # noqa: E402


@pytest.fixture(scope="module")
async def client():
    if os.path.exists("./test_techscreen.db"):
        os.remove("./test_techscreen.db")

    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_initial_data(session)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    if os.path.exists("./test_techscreen.db"):
        try:
            os.remove("./test_techscreen.db")
        except OSError:
            pass


@pytest.mark.asyncio
async def test_health_and_end_to_end_assessment_flow(client: AsyncClient):
    # 1. Health Check
    health_res = await client.get("/api/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "ok"
    assert health_res.json()["database"] == "connected"

    # 2. Unauthorized admin access rejected
    unauth = await client.get("/api/admin/assessments")
    assert unauth.status_code == 401

    # 3. Admin login
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 4. Verify seeded company profiles & curricula
    comp_res = await client.get("/api/admin/company-profiles", headers=headers)
    assert comp_res.status_code == 200
    companies = comp_res.json()
    assert len(companies) >= 16

    curr_res = await client.get("/api/admin/curricula", headers=headers)
    assert curr_res.status_code == 200
    curricula = curr_res.json()
    assert len(curricula) >= 6

    # 5. Create custom syllabus
    custom_curr = await client.post(
        "/api/admin/curricula/from-text",
        headers=headers,
        json={
            "title": "Distributed Backend JD",
            "raw_source_text": "1. Consistent Hashing\n2. Database Sharding\n3. Rate Limiting\n4. Concurrency",
        },
    )
    assert custom_curr.status_code == 201
    custom_curr_id = custom_curr.json()["id"]

    # 6. Create assessment & invite token
    create_res = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Rohan Verma",
            "candidate_email": "rohan@example.com",
            "interviewer_name": "Karthik Rao, Principal Engineer",
            "curriculum_id": custom_curr_id,
            "company_profile_id": companies[0]["id"],
            "duration_minutes": 45,
            "resume_raw_text": "Built high-throughput FastAPI microservices with PostgreSQL and Redis.",
        },
    )
    assert create_res.status_code == 201
    assessment = create_res.json()
    invite_token = assessment["invite_token"]

    # 7. Candidate validate & start
    val_res = await client.get(f"/api/candidate/{invite_token}")
    assert val_res.status_code == 200
    assert val_res.json()["status"] == "PENDING"

    start_res = await client.post(f"/api/candidate/{invite_token}/start")
    assert start_res.status_code == 200
    turn = start_res.json()["current_turn"]
    assert turn["turn_number"] == 1

    # 7b. Zero-credit noise / repeat answer guard
    repeat_res = await client.post(
        f"/api/candidate/{invite_token}/answer",
        json={"turn_id": turn["id"], "answer_text": "repeat please"},
    )
    assert repeat_res.status_code == 200
    assert repeat_res.json()["is_local_repeat"] is True
    assert repeat_res.json()["next_turn"] is None

    short_res = await client.post(
        f"/api/candidate/{invite_token}/answer",
        json={"turn_id": turn["id"], "answer_text": "uh ok"},
    )
    assert short_res.status_code == 200
    assert short_res.json()["is_local_repeat"] is True

    # 8. Answer turns until CODING round triggers (turn 3 -> coding)
    coding_problem = None
    for idx in range(3):
        ans_res = await client.post(
            f"/api/candidate/{invite_token}/answer",
            json={
                "turn_id": turn["id"],
                "answer_text": f"Detailed engineering explanation {idx + 1} covering hash maps, indexing, and O(N) scaling.",
            },
        )
        assert ans_res.status_code == 200
        ans_data = ans_res.json()
        turn = ans_data["next_turn"]
        if ans_data.get("coding_problem"):
            coding_problem = ans_data["coding_problem"]
            break

    assert coding_problem is not None

    # 9. Run custom Python code via local fallback sandbox
    run_res = await client.post(
        f"/api/candidate/{invite_token}/run-code",
        json={
            "language": "python",
            "source_code": "print(42)",
            "custom_input": "",
        },
    )
    assert run_res.status_code == 200
    assert run_res.json()["stdout"] == "42"
    assert run_res.json()["exit_code"] == 0

    # 9b. Run sample tests in ONE bundled call
    sample_res = await client.post(
        f"/api/candidate/{invite_token}/run-sample",
        json={
            "language": "python",
            "source_code": "print(2)",
            "test_cases": coding_problem["test_cases"],
        },
    )
    assert sample_res.status_code == 200
    assert sample_res.json()["runner_mode"] == "bundled_single_call"
    assert sample_res.json()["total_count"] == 2
    assert sample_res.json()["passed_count"] == 2

    # 10. Submit optimal Python solution for Subarray Sum Equals K
    subarray_solution = """import sys
def solve():
    data = sys.stdin.read().split()
    if not data:
        return
    n, k = int(data[0]), int(data[1])
    nums = list(map(int, data[2:2+n]))
    counts = {0: 1}
    prefix = 0
    ans = 0
    for x in nums:
        prefix += x
        ans += counts.get(prefix - k, 0)
        counts[prefix] = counts.get(prefix, 0) + 1
    print(ans)
if __name__ == '__main__':
    solve()
"""
    sub_res = await client.post(
        f"/api/candidate/{invite_token}/submit-code",
        json={
            "language": "python",
            "source_code": subarray_solution,
            "problem_title": coding_problem["problem_title"],
            "problem_statement": coding_problem["problem_statement"],
            "test_cases": coding_problem["test_cases"],
        },
    )
    assert sub_res.status_code == 200
    sub_data = sub_res.json()
    assert sub_data["submission"]["passed_count"] == sub_data["submission"]["total_count"]
    assert sub_data["submission"]["passed_count"] >= 4

    # 11. Finish assessment & verify single-use lock
    fin_res = await client.post(f"/api/candidate/{invite_token}/finish")
    assert fin_res.status_code == 200
    assert fin_res.json()["status"] == "COMPLETED"

    re_start = await client.post(f"/api/candidate/{invite_token}/start")
    assert re_start.status_code == 409

    # 12. Admin full report verification
    rep_res = await client.get(f"/api/admin/assessments/{assessment['id']}/report", headers=headers)
    assert rep_res.status_code == 200
    rep = rep_res.json()
    assert rep["final_report"]["readiness_score"] > 0
    assert rep["final_report"]["coding_score"] == 100.0
    assert len(rep["coding_submissions"]) == 1
    assert len(rep["turns"]) >= 4
    assert rep["assessment"]["token_usage_log"]["compiler_runs_count"] == 3


@pytest.mark.asyncio
async def test_bundled_code_runner_single_call(monkeypatch):
    from app.services import code_runner

    exec_calls = 0
    orig_exec = code_runner.execute_code

    async def counting_exec(*args, **kwargs):
        nonlocal exec_calls
        exec_calls += 1
        return await orig_exec(*args, **kwargs)

    monkeypatch.setattr(code_runner, "execute_code", counting_exec)

    cases = [
        {"input": "1 2\n", "expected_output": "3", "is_hidden": False},
        {"input": "10 20\n", "expected_output": "30", "is_hidden": False},
        {"input": "-5 5\n", "expected_output": "0", "is_hidden": True},
        {"input": "100 250\n", "expected_output": "350", "is_hidden": True},
    ]
    code = "a, b = map(int, input().split())\nprint(a + b)\n"
    passed, total, results, _ = await code_runner.grade_test_cases("python", code, cases)
    assert exec_calls == 1
    assert passed == 4
    assert total == 4
    assert len(results) == 4


@pytest.mark.asyncio
async def test_minimal_invite_without_email_or_resume(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    companies = (await client.get("/api/admin/company-profiles", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    # Create assessment using ONLY candidate_name, curriculum_id, and company_profile_id
    create_res = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Priya Nair",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
        },
    )
    assert create_res.status_code == 201
    data = create_res.json()
    assert data["candidate_email"] == ""
    token = data["invite_token"]

    start_res = await client.post(f"/api/candidate/{token}/start")
    assert start_res.status_code == 200
    q_text = start_res.json()["current_turn"]["ai_question"]
    assert "Priya" in q_text
    assert "background" not in q_text.lower()
    assert "resume" not in q_text.lower()


@pytest.mark.asyncio
async def test_batch_link_checkin_and_max_uses_cap(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    companies = (await client.get("/api/admin/company-profiles", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    # Create batch link capped at max_uses=2
    batch_res = await client.post(
        "/api/admin/batch-links",
        headers=headers,
        json={
            "title": "CSE Batch 2026",
            "company_profile_id": companies[0]["id"],
            "curriculum_id": curricula[0]["id"],
            "duration_minutes": 45,
            "max_uses": 2,
        },
    )
    assert batch_res.status_code == 201
    batch = batch_res.json()
    code = batch["batch_code"]
    assert batch["used_count"] == 0

    info_res = await client.get(f"/api/candidate/batch/{code}")
    assert info_res.status_code == 200
    assert info_res.json()["remaining_uses"] == 2
    assert info_res.json()["is_available"] is True

    # Student 1 & Student 2 check in concurrently/sequentially
    join1 = await client.post(
        f"/api/candidate/batch/{code}/join",
        json={
            "candidate_name": "Kiran Reddy",
            "candidate_email": "kiran@uni.edu",
            "curriculum_id": curricula[1]["id"],
        },
    )
    assert join1.status_code == 200
    join2 = await client.post(
        f"/api/candidate/batch/{code}/join",
        json={
            "candidate_name": "Meera Iyer",
            "candidate_email": "meera@uni.edu",
        },
    )
    assert join2.status_code == 200
    assert join1.json()["invite_token"] != join2.json()["invite_token"]

    # Student 3 exceeds max_uses=2 and gets 409 Conflict
    join3 = await client.post(
        f"/api/candidate/batch/{code}/join",
        json={"candidate_name": "Third Student", "candidate_email": "third@uni.edu"},
    )
    assert join3.status_code == 409


@pytest.mark.asyncio
async def test_gemini_exponential_backoff_retries(monkeypatch):
    from types import SimpleNamespace
    from app.services import gemini_service

    monkeypatch.setenv("GEMINI_API_KEY", "rate_limited_key")
    monkeypatch.setenv("GEMINI_API_KEYS", "")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3-flash-preview")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "")
    get_settings.cache_clear()

    sleep_delays = []

    async def fake_sleep(delay: float):
        sleep_delays.append(delay)

    attempts = 0

    class BackoffModels:
        async def generate_content(self, **_kwargs):
            nonlocal attempts
            attempts += 1
            if attempts < 3:
                raise RuntimeError("429 RESOURCE_EXHAUSTED")
            return SimpleNamespace(text='{"ok": true}')

    class BackoffClient:
        def __init__(self, api_key: str):
            self.aio = SimpleNamespace(models=BackoffModels())

    monkeypatch.setattr(gemini_service.asyncio, "sleep", fake_sleep)
    monkeypatch.setattr(gemini_service.genai, "Client", BackoffClient)

    res = await gemini_service._generate_json("hello")
    assert res == {"ok": True}
    assert attempts == 3
    assert len(sleep_delays) == 2
    assert sleep_delays[1] > sleep_delays[0]

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_campus_year_calibration_and_free_text_topics(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    companies = (await client.get("/api/admin/company-profiles", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    # Create 2nd Year assessment with free-text custom topics
    create_res = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Arjun Mehta",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
            "academic_year": "2nd Year",
            "custom_topics_text": "SQL Joins & Normalization, Binary Search Trees, OOPS Polymorphism",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["academic_year"] == "2nd Year"
    assert "SQL Joins & Normalization" in created["custom_topics_text"]
    token = created["invite_token"]

    # Turn 1 must start at L2 warm-up and adhere to free-text topics
    start_res = await client.post(f"/api/candidate/{token}/start")
    assert start_res.status_code == 200
    t1 = start_res.json()["current_turn"]
    assert t1["difficulty_level"] == 2
    assert t1["topic_tag"] == "SQL Joins & Normalization"

    # Progress through Turn 3 -> Coding round; verify 2nd-Year difficulty cap (<=3) and 5 test cases
    turn = t1
    coding_prob = None
    for idx in range(3):
        ans = await client.post(
            f"/api/candidate/{token}/answer",
            json={
                "turn_id": turn["id"],
                "answer_text": f"Explanation {idx+1} covering inner joins, foreign keys, normalization, and BST invariants with clean examples.",
            },
        )
        assert ans.status_code == 200
        d = ans.json()
        turn = d["next_turn"]
        assert turn["difficulty_level"] <= 3
        if d.get("coding_problem"):
            coding_prob = d["coding_problem"]
            break

    assert coding_prob is not None
    assert len(coding_prob["test_cases"]) == 5
    hidden_count = sum(1 for tc in coding_prob["test_cases"] if tc["is_hidden"])
    assert hidden_count == 3


@pytest.mark.asyncio
async def test_proctoring_event_logging_and_termination_threshold(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    companies = (await client.get("/api/admin/company-profiles", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    create_res = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Vikram Rao",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
            "max_violations": 2,
        },
    )
    assert create_res.status_code == 201
    assessment = create_res.json()
    token = assessment["invite_token"]

    # Non-focus event logs flag without incrementing focus strike termination
    p1 = await client.post(
        f"/api/candidate/{token}/proctor-event",
        json={"event_type": "EXTERNAL_PASTE_ATTEMPT", "detail": "Blocked external paste"},
    )
    assert p1.status_code == 200
    assert p1.json()["integrity_violations_count"] == 1
    assert p1.json()["focus_violations_count"] == 0
    assert p1.json()["should_terminate"] is False

    # Focus strike 1 of 2 (SECONDARY_LOCK_BROKEN)
    p2 = await client.post(
        f"/api/candidate/{token}/proctor-event",
        json={"event_type": "SECONDARY_LOCK_BROKEN", "detail": "Secondary lock window closed"},
    )
    assert p2.status_code == 200
    assert p2.json()["focus_violations_count"] == 1
    assert p2.json()["should_terminate"] is False

    # Focus strike 2 of 2 (FOCUS_LOST) triggers should_terminate=True
    p3 = await client.post(
        f"/api/candidate/{token}/proctor-event",
        json={"event_type": "FOCUS_LOST", "detail": "Window focus lost"},
    )
    assert p3.status_code == 200
    assert p3.json()["integrity_violations_count"] == 3
    assert p3.json()["focus_violations_count"] == 2
    assert p3.json()["should_terminate"] is True

    # Verify Admin report shows all 3 proctoring events
    rep = (
        await client.get(f"/api/admin/assessments/{assessment['id']}/report", headers=headers)
    ).json()
    assert rep["assessment"]["integrity_violations_count"] == 3
    assert len(rep["assessment"]["proctoring_events"]) == 3


@pytest.mark.asyncio
async def test_custom_company_and_evaluation_weights(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    companies = (await client.get("/api/admin/company-profiles", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    create_res = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Neha Kapoor",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
            "custom_company_name": "Visa Campus Drive",
            "evaluation_weights": {
                "dsa": 30,
                "cs_fundamentals": 40,
                "system_design": 10,
                "behavioral": 20,
            },
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["company_name"] == "Visa Campus Drive"
    assert created["evaluation_weights"] == {
        "oa_exam": 0,
        "dsa": 30,
        "machine_coding_lld": 0,
        "cs_fundamentals": 40,
        "system_design": 10,
        "debugging_code_review": 5,
        "behavioral": 20,
    }

    val = await client.get(f"/api/candidate/{created['invite_token']}")
    assert val.status_code == 200
    assert val.json()["company_name"] == "Visa Campus Drive"


@pytest.mark.asyncio
async def test_gemini_multi_key_failover(monkeypatch):
    from types import SimpleNamespace
    from app.services import gemini_service

    monkeypatch.setenv("GEMINI_API_KEY", "key_one")
    monkeypatch.setenv("GEMINI_API_KEYS", "key_two, key_one, key_three")
    get_settings.cache_clear()

    keys = get_settings().gemini_api_keys_list
    assert keys == ["key_one", "key_two", "key_three"]

    calls = []

    class FakeModels:
        def __init__(self, api_key: str):
            self.api_key = api_key

        async def generate_content(self, **_kwargs):
            calls.append(self.api_key)
            if self.api_key == "key_one":
                raise RuntimeError("429 RESOURCE_EXHAUSTED")
            return SimpleNamespace(text='{"status": "rotated_ok"}')

    class FakeClient:
        def __init__(self, api_key: str):
            self.aio = SimpleNamespace(models=FakeModels(api_key))

    gemini_service._active_key_index = 0
    monkeypatch.setattr(gemini_service.genai, "Client", FakeClient)

    result = await gemini_service._generate_json("test prompt")
    assert result == {"status": "rotated_ok"}
    assert calls == ["key_one", "key_two"]
    assert gemini_service._active_key_index == 1

    # Next call should stay on key_two without retrying exhausted key_one
    calls.clear()
    result2 = await gemini_service._generate_json("test prompt 2")
    assert result2 == {"status": "rotated_ok"}
    assert calls == ["key_two"]

    # Now test model fallback when primary model fails across all keys
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3-flash-preview")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "gemini-3.5-flash-lite")
    get_settings.cache_clear()

    model_calls = []

    class ModelFailoverModels:
        def __init__(self, api_key: str):
            self.api_key = api_key

        async def generate_content(self, model: str, **_kwargs):
            model_calls.append((model, self.api_key))
            if model == "gemini-3-flash-preview":
                raise RuntimeError("429 RESOURCE_EXHAUSTED")
            return SimpleNamespace(text='{"status": "fallback_model_ok"}')

    class ModelFailoverClient:
        def __init__(self, api_key: str):
            self.aio = SimpleNamespace(models=ModelFailoverModels(api_key))

    gemini_service._active_key_index = 0
    monkeypatch.setattr(gemini_service.genai, "Client", ModelFailoverClient)
    result3 = await gemini_service._generate_json("test prompt 3")
    assert result3 == {"status": "fallback_model_ok"}
    assert model_calls == [
        ("gemini-3-flash-preview", "key_one"),
        ("gemini-3-flash-preview", "key_two"),
        ("gemini-3-flash-preview", "key_three"),
        ("gemini-3.5-flash-lite", "key_one"),
    ]

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_company_profile_crud(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    # Create custom company profile via /api/admin/companies
    create_res = await client.post(
        "/api/admin/companies",
        headers=headers,
        json={
            "name": "Zoho Product Studio",
            "style_prompt": "Focus on strong C/Java fundamentals, low-level OOP, and bug-free coding.",
            "custom_notes": "Emphasize multi-round machine coding and edge-case debugging.",
            "oa_exam_weight": 25,
            "dsa_weight": 25,
            "machine_coding_lld_weight": 20,
            "cs_fundamentals_weight": 15,
            "system_design_weight": 0,
            "debugging_code_review_weight": 10,
            "behavioral_weight": 5,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["name"] == "Zoho Product Studio"
    assert created["is_preset"] is False
    assert created["machine_coding_lld_weight"] == 20

    # Edit custom company profile
    upd_res = await client.put(
        f"/api/admin/companies/{created['id']}",
        headers=headers,
        json={
            "name": "Zoho Corp Labs",
            "custom_notes": "Updated Zoho L2 LLD emphasis.",
            "oa_exam_weight": 20,
            "dsa_weight": 30,
            "machine_coding_lld_weight": 20,
            "cs_fundamentals_weight": 15,
            "system_design_weight": 0,
            "debugging_code_review_weight": 10,
            "behavioral_weight": 5,
        },
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["name"] == "Zoho Corp Labs"
    assert upd_res.json()["dsa_weight"] == 30

    # Delete custom company profile
    del_res = await client.delete(f"/api/admin/companies/{created['id']}", headers=headers)
    assert del_res.status_code == 204


@pytest.mark.asyncio
async def test_oa_exam_and_full_loop_flow(client: AsyncClient):
    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    companies = (await client.get("/api/admin/companies", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    # 1. Standalone OA_EXAM with negative marking
    oa_create = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Neha Kulkarni",
            "candidate_email": "neha@example.com",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
            "duration_minutes": 45,
            "academic_year": "4th Year",
            "custom_topics_text": "Arrays, SQL Joins, Debugging",
            "assessment_mode": "OA_EXAM",
            "negative_marking": True,
        },
    )
    assert oa_create.status_code == 201
    oa_assessment = oa_create.json()
    oa_token = oa_assessment["invite_token"]
    assert oa_assessment["assessment_mode"] == "OA_EXAM"
    assert oa_assessment["negative_marking"] is True

    # Candidate validates OA token
    val_res = await client.get(f"/api/candidate/{oa_token}")
    assert val_res.status_code == 200
    assert val_res.json()["assessment_mode"] == "OA_EXAM"
    assert val_res.json()["oa_completed"] is False

    # Start OA exam (caches generated exam)
    oa_start = await client.post(f"/api/candidate/{oa_token}/oa/start")
    assert oa_start.status_code == 200
    start_data = oa_start.json()
    assert len(start_data["mcqs"]) == 10
    cats = [q["category"] for q in start_data["mcqs"]]
    assert cats.count("QUANT") >= 3
    assert cats.count("REASONING") >= 3
    assert cats.count("TECHNICAL") >= 2
    assert len(start_data["coding_problems"]) >= 1

    first_prob = start_data["coding_problems"][0]
    run_res = await client.post(
        f"/api/candidate/{oa_token}/oa/run",
        json={
            "problem_id": first_prob["id"],
            "language": "python",
            "source_code": first_prob["starter_code"].get("python", "print(0)"),
        },
    )
    assert run_res.status_code == 200
    assert run_res.json()["runner_mode"] == "bundled_single_call"

    # Submit OA exam (first question wrong -> tests negative marking math deterministically)
    mcq_answers = {q["id"]: 3 for q in start_data["mcqs"]}
    oa_sub = await client.post(
        f"/api/candidate/{oa_token}/oa/submit",
        json={
            "mcq_answers": mcq_answers,
            "marked_for_review": [start_data["mcqs"][0]["id"]],
            "coding_solutions": [
                {
                    "problem_id": p["id"],
                    "language": "python",
                    "source_code": p["starter_code"].get("python", ""),
                }
                for p in start_data["coding_problems"]
            ],
        },
    )
    assert oa_sub.status_code == 200
    sub_data = oa_sub.json()
    assert sub_data["status"] == "COMPLETED"
    assert sub_data["next_route"] == f"/assess/{oa_token}/complete"

    # Report exists in Admin with sectional accuracy breakdown
    rep_res = await client.get(f"/api/admin/assessments/{oa_assessment['id']}/report", headers=headers)
    assert rep_res.status_code == 200
    oa_state = rep_res.json()["assessment"]["oa_exam_state_json"]
    assert oa_state["oa_submitted"] is True
    assert oa_state["oa_pattern"] == "CAMPUS_STANDARD"
    assert oa_state["section_breakdown"]["QUANT"]["total"] >= 3
    assert oa_state["section_breakdown"]["REASONING"]["total"] >= 3
    assert oa_state["section_breakdown"]["TECHNICAL"]["total"] >= 2
    assert rep_res.json()["final_report"] is not None

    # 2. FULL_LOOP unlocks Live Interview after OA submission
    loop_create = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Arjun Nair",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
            "duration_minutes": 60,
            "academic_year": "3rd Year",
            "assessment_mode": "FULL_LOOP",
            "oa_pattern": "CAMPUS_STANDARD",
            "negative_marking": False,
        },
    )
    assert loop_create.status_code == 201
    loop_token = loop_create.json()["invite_token"]

    loop_oa_start = await client.post(f"/api/candidate/{loop_token}/oa/start")
    assert loop_oa_start.status_code == 200
    loop_cats = [q["category"] for q in loop_oa_start.json()["mcqs"]]
    assert "QUANT" in loop_cats and "REASONING" in loop_cats and "TECHNICAL" in loop_cats
    loop_sub = await client.post(
        f"/api/candidate/{loop_token}/oa/submit",
        json={"mcq_answers": {}, "marked_for_review": [], "coding_solutions": []},
    )
    assert loop_sub.status_code == 200
    assert loop_sub.json()["status"] == "OA_COMPLETED_UNLOCK_INTERVIEW"
    assert loop_sub.json()["next_route"] == f"/assess/{loop_token}/live"

    # Candidate validate now marks oa_completed=True and allows /start for Live Interview
    val_after = await client.get(f"/api/candidate/{loop_token}")
    assert val_after.status_code == 200
    assert val_after.json()["oa_completed"] is True

    live_start = await client.post(f"/api/candidate/{loop_token}/start")
    assert live_start.status_code == 200
    assert live_start.json()["current_turn"]["turn_number"] == 1


@pytest.mark.asyncio
async def test_oa_distribution_guard_enforces_quant_and_reasoning():
    from app.services import gemini_service

    # Simulate an LLM accidentally returning 100% technical questions in CAMPUS_STANDARD mode
    tech_only_payload = {
        "mcqs": [
            {
                "id": f"q{i}",
                "category": "TECHNICAL",
                "topic": "OS",
                "question": f"Tech Q{i}",
                "options": ["A", "B", "C", "D"],
                "correct_index": 0,
                "explanation": "exp",
            }
            for i in range(1, 7)
        ],
        "coding_problems": [],
    }
    fallback = gemini_service._default_oa_exam("TCS Prime", "4th Year", ["DSA"], "CAMPUS_STANDARD")
    enforced = gemini_service._enforce_oa_distribution(tech_only_payload, "CAMPUS_STANDARD", fallback)
    cats = [q["category"] for q in enforced["mcqs"]]
    assert cats.count("QUANT") >= 3
    assert cats.count("REASONING") >= 3
    assert cats.count("TECHNICAL") >= 2

    # PRODUCT_TECH keeps 100% TECHNICAL
    prod = gemini_service._enforce_oa_distribution(tech_only_payload, "PRODUCT_TECH", fallback)
    assert all(q["category"] == "TECHNICAL" for q in prod["mcqs"])


@pytest.mark.asyncio
async def test_quota_exhausted_auto_completes_deterministically(client: AsyncClient, monkeypatch):
    from app.services import gemini_service

    settings = get_settings()
    login_res = await client.post(
        "/api/admin/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}
    companies = (await client.get("/api/admin/companies", headers=headers)).json()
    curricula = (await client.get("/api/admin/curricula", headers=headers)).json()

    create_res = await client.post(
        "/api/admin/assessments",
        headers=headers,
        json={
            "candidate_name": "Kiran Rao",
            "curriculum_id": curricula[0]["id"],
            "company_profile_id": companies[0]["id"],
            "duration_minutes": 45,
        },
    )
    assert create_res.status_code == 201
    assessment = create_res.json()
    token = assessment["invite_token"]

    start_res = await client.post(f"/api/candidate/{token}/start")
    assert start_res.status_code == 200
    assert start_res.json()["quota_exhausted"] is False
    turn_id = start_res.json()["current_turn"]["id"]

    # Simulate all keys & models exhausting daily quota with 429 RESOURCE_EXHAUSTED
    monkeypatch.setenv("GEMINI_API_KEY", "key_a")
    monkeypatch.setenv("GEMINI_API_KEYS", "key_b")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3-flash-preview")
    monkeypatch.setenv("GEMINI_QA_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "gemini-3.5-flash-lite")
    get_settings.cache_clear()

    async def fake_sleep(_delay: float):
        return None

    class ExhaustedModels:
        async def generate_content(self, **_kwargs):
            raise RuntimeError("429 RESOURCE_EXHAUSTED daily quota limit reached")

    class ExhaustedClient:
        def __init__(self, api_key: str):
            from types import SimpleNamespace
            self.aio = SimpleNamespace(models=ExhaustedModels())

    monkeypatch.setattr(gemini_service.asyncio, "sleep", fake_sleep)
    monkeypatch.setattr(gemini_service.genai, "Client", ExhaustedClient)

    ans_res = await client.post(
        f"/api/candidate/{token}/answer",
        json={
            "turn_id": turn_id,
            "answer_text": "We use consistent hashing with virtual nodes to minimize key movement across shards.",
        },
    )
    assert ans_res.status_code == 200
    ans_data = ans_res.json()
    assert ans_data["quota_exhausted"] is True
    assert ans_data["should_conclude"] is True
    assert ans_data["next_turn"] is None

    # Verify assessment is now COMPLETED with deterministic final report and Admin flag
    rep_res = await client.get(f"/api/admin/assessments/{assessment['id']}/report", headers=headers)
    assert rep_res.status_code == 200
    rep = rep_res.json()
    assert rep["assessment"]["status"] == "COMPLETED"
    assert rep["assessment"]["auto_completed_reason"] == "API_QUOTA_EXHAUSTED"
    assert rep["final_report"] is not None
    assert rep["final_report"]["readiness_score"] > 0

    get_settings.cache_clear()
