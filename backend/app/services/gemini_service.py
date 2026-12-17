"""Gemini AI service with aggressive context compression, output caps, and multi-key/model failover."""

import asyncio
import json
import random
import re
from typing import Any, Literal

from google import genai
from google.genai import types

from app.config import get_settings

_active_key_index = 0

MAX_TOKENS_QA = 220
MAX_TOKENS_PARSE = 600
MAX_TOKENS_CODING_GEN = 500
MAX_TOKENS_REPORT = 800


YEAR_CALIBRATION_GUIDANCE: dict[str, dict[str, Any]] = {
    "2nd Year": {
        "min_diff": 1,
        "max_diff": 3,
        "coding_level": "LeetCode Easy / foundational placement",
        "guidance": (
            "2nd-Year B.Tech Foundations & Internship Prep (Cap L1-L3): focus on core programming logic, "
            "Arrays, Strings, Hashing, Linked Lists, Stacks/Queues, basic Trees, OOP principles, and basic SQL queries. "
            "Avoid distributed systems or advanced DP unless explicitly requested in custom topics."
        ),
    },
    "3rd Year": {
        "min_diff": 2,
        "max_diff": 4,
        "coding_level": "LeetCode Easy-Medium / summer internship drive",
        "guidance": (
            "3rd-Year B.Tech Internship Drive (Cap L2-L4): medium DSA (Trees, Graphs, Recursion/Backtracking, standard DP), "
            "core OS (processes/threads, synchronization, paging), DBMS (indexing, ACID, transactions, joins), and project walkthroughs."
        ),
    },
    "4th Year": {
        "min_diff": 2,
        "max_diff": 4,
        "coding_level": "LeetCode Medium / full campus placement",
        "guidance": (
            "4th-Year B.Tech Final Campus Placement (Cap L2-L4): clean problem-solving with optimal time/space complexity, "
            "edge-case handling, CS fundamentals under follow-up pressure, practical API/DB schema design, and behavioral ownership."
        ),
    },
}


def get_year_calibration(academic_year: str) -> dict[str, Any]:
    return YEAR_CALIBRATION_GUIDANCE.get(academic_year, YEAR_CALIBRATION_GUIDANCE["4th Year"])


def build_interviewer_system_instruction(
    interviewer_name: str,
    company_name: str,
    company_style_prompt: str,
    academic_year: str = "4th Year",
    evaluation_weights: dict[str, int] | None = None,
) -> str:
    """Compact system prompt for Karthik Rao calibrated for Indian campus placements."""
    cal = get_year_calibration(academic_year)
    w = evaluation_weights or {
        "oa_exam": 0,
        "dsa": 35,
        "machine_coding_lld": 0,
        "cs_fundamentals": 25,
        "system_design": 20,
        "debugging_code_review": 5,
        "behavioral": 15,
    }
    weight_str = (
        f"OA {w.get('oa_exam', 0)}%, DSA {w.get('dsa', 35)}%, "
        f"Machine Coding/LLD {w.get('machine_coding_lld', 0)}%, "
        f"CS Core {w.get('cs_fundamentals', 25)}%, System Design {w.get('system_design', 20)}%, "
        f"Debugging {w.get('debugging_code_review', 5)}%, Behavioral {w.get('behavioral', 15)}%"
    )
    return (
        f"You are {interviewer_name}, Principal Software Engineer (15+ yrs exp, Hyderabad/Bengaluru) "
        f"conducting an undergraduate B.Tech/BE campus placement screening for {company_name} "
        "(realistic bar like TCS Digital/Prime, Infosys Specialist, Amazon, Microsoft, Goldman Sachs, Visa, Oracle campus drives — "
        "never obscure competitive-programming trivia or senior staff-architect extremes). "
        f"Calibration: {cal['guidance']} Focus Weights: {weight_str}. "
        "Tone: warm, pragmatic, sharp; never use 'coach', 'mock', 'practice', or 'study'. "
        "Natural phrasing: 'Okay, fair enough.', 'Walk me through your approach.', 'Let's check the time complexity here.' "
        "Spoken rules: 2-3 concise sentences max, ZERO markdown (*, **, `, #, -), ask ONE clear question. "
        f"Style: {company_style_prompt[:120]}"
    )


def strip_markdown_for_speech(text: str) -> str:
    """Remove markdown formatting so text reads cleanly through Web Speech synthesis."""
    cleaned = re.sub(r"```[\s\S]*?```", " ", text)
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", cleaned)
    cleaned = re.sub(r"\*([^*]+)\*", r"\1", cleaned)
    cleaned = re.sub(r"^\s*[-*#>]+\s*", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def compress_resume_context(resume_parsed: dict[str, Any]) -> dict[str, Any]:
    """Compress parsed resume to <= 300 tokens (skills, top 3 projects, 1-line education)."""
    if not isinstance(resume_parsed, dict) or not resume_parsed:
        return {}
    skills = [str(s)[:30] for s in (resume_parsed.get("skills") or [])[:10]]
    raw_projects = resume_parsed.get("projects") or []
    projects = []
    for p in raw_projects[:3]:
        if isinstance(p, dict):
            projects.append(
                {
                    "n": str(p.get("name", ""))[:50],
                    "t": [str(x)[:20] for x in (p.get("tech_stack") or [])[:4]],
                    "s": str(p.get("summary", ""))[:110],
                }
            )
    return {
        "skills": skills,
        "projects": projects,
        "edu": str(resume_parsed.get("education", ""))[:80],
    }


def compress_session_state(session_state: dict[str, Any]) -> dict[str, Any]:
    """Maintain rolling session state summary capped within ~150 tokens."""
    if not isinstance(session_state, dict):
        session_state = {}
    return {
        "covered": [str(t)[:40] for t in (session_state.get("covered_topics") or [])[-6:]],
        "diff": int(session_state.get("current_difficulty") or 2),
        "gaps": [str(g)[:50] for g in (session_state.get("identified_gaps") or [])[-4:]],
        "last_q": str(session_state.get("last_question", ""))[:140],
        "last_a": str(session_state.get("last_answer", ""))[:160],
    }


def _build_thinking_config() -> types.ThinkingConfig:
    """Disable thinking tokens where supported to avoid paying quota on hidden reasoning."""
    fields = getattr(types.ThinkingConfig, "model_fields", {})
    kwargs: dict[str, Any] = {"include_thoughts": False}
    if "thinking_budget" in fields:
        kwargs["thinking_budget"] = 0
    return types.ThinkingConfig(**kwargs)


BASE_RETRY_DELAY_SECONDS = 0.8
MAX_RATE_LIMIT_RETRIES = 3


def _is_retryable_gemini_error(exc: Exception) -> bool:
    """Return True for rate-limit (429) or transient availability/timeout errors."""
    msg = str(exc).lower()
    return any(
        token in msg
        for token in ("429", "resource_exhausted", "rate", "quota", "503", "unavailable", "timeout")
    )


async def _generate_json_with_usage(
    prompt: str,
    max_output_tokens: int,
    tier: Literal["qa", "standard"] = "standard",
    system_instruction: str | None = None,
    temperature: float = 0.35,
) -> tuple[dict[str, Any] | list[Any] | None, dict[str, int]]:
    """Call Gemini API with output caps, multi-key failover, and exponential-backoff retries."""
    global _active_key_index
    settings = get_settings()
    all_keys = settings.gemini_api_keys_list
    models = settings.gemini_qa_models_list if tier == "qa" else settings.gemini_models_list
    zero_usage: dict[str, Any] = {"input_tokens": 0, "output_tokens": 0, "quota_exhausted": False}
    if not all_keys or not models:
        return None, zero_usage

    config = types.GenerateContentConfig(
        response_mime_type="application/json",
        temperature=temperature,
        max_output_tokens=max_output_tokens,
        system_instruction=system_instruction,
        thinking_config=_build_thinking_config(),
    )

    start_idx = _active_key_index % len(all_keys)
    ordered_keys = all_keys[start_idx:] + all_keys[:start_idx]
    exhausted_quota = False

    for attempt in range(MAX_RATE_LIMIT_RETRIES + 1):
        saw_retryable = False
        for model_name in models:
            for offset, api_key in enumerate(ordered_keys):
                try:
                    client = genai.Client(api_key=api_key)
                    response = await client.aio.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=config,
                    )
                    um = getattr(response, "usage_metadata", None)
                    usage: dict[str, Any] = {
                        "input_tokens": int(getattr(um, "prompt_token_count", 0) or 0),
                        "output_tokens": int(getattr(um, "candidates_token_count", 0) or 0),
                        "quota_exhausted": False,
                    }
                    raw_text = (response.text or "").strip()
                    if not raw_text:
                        continue
                    parsed = json.loads(raw_text)
                    _active_key_index = (start_idx + offset) % len(all_keys)
                    return parsed, usage
                except Exception as exc:
                    if _is_retryable_gemini_error(exc):
                        saw_retryable = True
                        exhausted_quota = True
                    continue

        if not saw_retryable or attempt >= MAX_RATE_LIMIT_RETRIES:
            break
        delay = BASE_RETRY_DELAY_SECONDS * (2**attempt) + random.uniform(0.05, 0.25)
        await asyncio.sleep(delay)

    return None, {"input_tokens": 0, "output_tokens": 0, "quota_exhausted": exhausted_quota}


async def _generate_json(
    prompt: str,
    system_instruction: str | None = None,
    temperature: float = 0.35,
    max_output_tokens: int = MAX_TOKENS_QA,
    tier: Literal["qa", "standard"] = "standard",
) -> dict[str, Any] | list[Any] | None:
    """Convenience wrapper returning only parsed JSON."""
    data, _ = await _generate_json_with_usage(
        prompt=prompt,
        max_output_tokens=max_output_tokens,
        tier=tier,
        system_instruction=system_instruction,
        temperature=temperature,
    )
    return data


# ==============================================================================
# 1. SYLLABUS & RESUME PARSING (RUN ONCE AT SETUP, MAX 600 OUTPUT TOKENS)
# ==============================================================================


async def parse_syllabus_to_topics(title: str, raw_text: str) -> list[dict[str, Any]]:
    """Parse a custom syllabus/JD once and cache in DB (max_output_tokens=600)."""
    prompt = f"""Extract 4-6 concise interview competencies from "{title}".
Text:
{raw_text[:8000]}

Return JSON: {{"topics":[{{"topic":"str","subtopics":["str"],"weight":25,"sample_focus":"1 short sentence"}}]}}"""

    data, _ = await _generate_json_with_usage(
        prompt,
        max_output_tokens=MAX_TOKENS_PARSE,
        tier="standard",
        temperature=0.2,
    )
    if isinstance(data, dict) and isinstance(data.get("topics"), list) and data["topics"]:
        return data["topics"][:6]

    lines = [
        re.sub(r"^[\-\*\d\.\)\s]+", "", ln).strip()
        for ln in raw_text.splitlines()
        if ln.strip() and len(ln.strip()) > 3
    ]
    unique_lines = list(dict.fromkeys(lines))[:6]
    if not unique_lines:
        unique_lines = [
            "Data Structures & Algorithms",
            "Operating Systems & Concurrency",
            "Database Management & SQL",
            "System Architecture & APIs",
        ]
    per_weight = max(10, 100 // len(unique_lines))
    return [
        {
            "topic": item[:80],
            "subtopics": ["Core concepts", "Edge cases", "Production trade-offs"],
            "weight": per_weight,
            "sample_focus": f"Evaluate practical depth in {item[:60]}.",
        }
        for item in unique_lines
    ]


async def parse_resume_text(raw_text: str) -> dict[str, Any]:
    """Extract compact structured resume JSON once (<=300 tokens, max_output_tokens=600)."""
    if not raw_text.strip():
        return {"skills": [], "projects": [], "experience_summary": "", "education": ""}

    prompt = f"""Extract a compact candidate summary (keep under 250 words total).
Resume:
{raw_text[:8000]}

Return JSON:
{{"skills":["top 10 skills"],"projects":[{{"name":"str","tech_stack":["str"],"summary":"1 short sentence"}}],"experience_summary":"1 sentence","education":"1 short line"}}"""

    data, _ = await _generate_json_with_usage(
        prompt,
        max_output_tokens=MAX_TOKENS_PARSE,
        tier="standard",
        temperature=0.1,
    )
    if isinstance(data, dict) and "skills" in data:
        compressed = compress_resume_context(data)
        return {
            "skills": compressed.get("skills", []),
            "projects": [
                {"name": p["n"], "tech_stack": p["t"], "summary": p["s"]}
                for p in compressed.get("projects", [])
            ],
            "experience_summary": str(data.get("experience_summary", ""))[:160],
            "education": compressed.get("edu", ""),
        }

    common_skills = [
        "Python", "C++", "Java", "JavaScript", "TypeScript", "React", "FastAPI",
        "Node.js", "SQL", "PostgreSQL", "Docker", "AWS", "Redis", "Git", "Linux",
    ]
    lower = raw_text.lower()
    detected = [s for s in common_skills if s.lower() in lower][:10]
    return {
        "skills": detected or ["Python", "Data Structures", "SQL"],
        "projects": [
            {
                "name": "Primary Software Project",
                "tech_stack": detected[:4] or ["Python", "SQL"],
                "summary": raw_text[:140].replace("\n", " "),
            }
        ],
        "experience_summary": "Candidate profile extracted from PDF.",
        "education": "Engineering / Computer Science",
    }


# ==============================================================================
# 2. LIVE INTERVIEW ORCHESTRATION (QA TIER, MAX 220 OUTPUT TOKENS)
# ==============================================================================


def _extract_priority_topics(
    topics: list[dict[str, Any]],
    custom_topics_text: str = "",
) -> list[str]:
    """Combine admin free-text custom topics (prioritized) with syllabus topics."""
    custom_items = [
        item.strip()
        for item in re.split(r"[,;\n|]+", custom_topics_text or "")
        if item.strip()
    ]
    syllabus_items = [str(t.get("topic", "")).strip() for t in topics if t.get("topic")]
    merged: list[str] = []
    for item in custom_items + syllabus_items:
        clean = item[:55]
        if clean and clean not in merged:
            merged.append(clean)
    return merged[:8] or ["Core Computer Science"]


async def generate_opening_question(
    candidate_name: str,
    interviewer_name: str,
    company_name: str,
    company_style_prompt: str,
    topics: list[dict[str, Any]],
    resume_parsed: dict[str, Any] | None,
    academic_year: str = "4th Year",
    custom_topics_text: str = "",
    evaluation_weights: dict[str, int] | None = None,
) -> dict[str, Any]:
    """Generate Turn 1 warm-up L2 baseline question mapped directly to priority topics."""
    first_name = candidate_name.strip().split()[0] if candidate_name.strip() else "there"
    priority_topics = _extract_priority_topics(topics, custom_topics_text)
    first_topic = priority_topics[0]
    sys_prompt = build_interviewer_system_instruction(
        interviewer_name, company_name, company_style_prompt, academic_year, evaluation_weights
    )
    compact_resume = compress_resume_context(resume_parsed or {})
    has_resume = bool(compact_resume.get("skills") or compact_resume.get("projects"))

    if has_resume:
        prompt = (
            f"Candidate: {candidate_name} ({academic_year}). Resume: {json.dumps(compact_resume)}. "
            f"Priority Topics (>=80% adherence): {json.dumps(priority_topics)}. "
            f"Turn 1 Warm-up (Difficulty L2): Greet {first_name} briefly and ask ONE practical baseline question on {first_topic} "
            "(2-3 spoken sentences, no markdown). "
            f'Return JSON: {{"topic":"{first_topic}","q":"spoken greeting and question"}}'
        )
    else:
        prompt = (
            f"Candidate: {candidate_name} ({academic_year}). "
            f"Priority Topics (>=80% adherence): {json.dumps(priority_topics)}. "
            "No resume provided: skip resume/project questions completely. "
            f"Turn 1 Warm-up (Difficulty L2): Greet {first_name} warmly and ask ONE straightforward baseline question on {first_topic} "
            "to settle nerves (2-3 spoken sentences, no markdown). "
            f'Return JSON: {{"topic":"{first_topic}","q":"spoken greeting and question"}}'
        )

    data, usage = await _generate_json_with_usage(
        prompt,
        max_output_tokens=MAX_TOKENS_QA,
        tier="qa",
        system_instruction=sys_prompt,
        temperature=0.45,
    )
    if isinstance(data, dict) and (data.get("q") or data.get("ai_question")):
        q_text = str(data.get("q") or data.get("ai_question"))
        return {
            "round_type": "TECHNICAL_QA",
            "topic_tag": str(data.get("topic") or data.get("topic_tag") or first_topic),
            "difficulty_level": 2,
            "ai_question": strip_markdown_for_speech(q_text),
            "quota_exhausted": False,
            "_usage": usage,
        }

    if has_resume:
        skills = compact_resume.get("skills") or []
        projects = compact_resume.get("projects") or []
        proj_hint = f" on {projects[0]['n']}" if projects else ""
        skill_hint = f" using {skills[0]}" if skills else ""
        fallback_q = (
            f"Hi {first_name}, I'm {interviewer_name.split(',')[0]} and I'll be leading your technical assessment today. "
            f"Looking at your background{proj_hint}{skill_hint}, let's start with {first_topic}. "
            f"Walk me through the core idea behind {first_topic} and where you would apply it in a real application."
        )
    else:
        fallback_q = (
            f"Hi {first_name}, I'm {interviewer_name.split(',')[0]} and I'll be leading your technical assessment today. "
            f"Let's start with a baseline question on {first_topic}. "
            f"Can you walk me through how {first_topic} works in practice and give one concrete example?"
        )

    return {
        "round_type": "TECHNICAL_QA",
        "topic_tag": first_topic,
        "difficulty_level": 2,
        "ai_question": fallback_q,
        "quota_exhausted": bool(usage.get("quota_exhausted", False)),
        "_usage": usage,
    }


async def generate_coding_problem(
    company_name: str,
    company_style_prompt: str,
    topics: list[dict[str, Any]],
    academic_year: str = "4th Year",
    custom_topics_text: str = "",
) -> tuple[dict[str, Any], dict[str, int]]:
    """Generate a campus placement coding problem (Easy-Medium, 2 visible + 3 hidden tests)."""
    priority_topics = _extract_priority_topics(topics, custom_topics_text)
    cal = get_year_calibration(academic_year)
    prompt = (
        f"Create ONE realistic campus placement coding problem ({cal['coding_level']}) for {academic_year} student, "
        f"aligned with {company_name} and topics: {json.dumps(priority_topics[:5])}. "
        "Clear problem statement (not obscure competitive programming), reads stdin and prints stdout. "
        "Include starter_code (python, cpp, java), 2 examples, and 5 test_cases (2 is_hidden:false, 3 is_hidden:true edge cases). "
        'Return JSON: {"problem_title":"str","problem_statement":"concise str","constraints":["str"],'
        '"examples":[{"input":"str","output":"str"}],"starter_code":{"python":"str","cpp":"str","java":"str"},'
        '"test_cases":[{"input":"str","expected_output":"str","is_hidden":false}]}'
    )
    data, usage = await _generate_json_with_usage(
        prompt,
        max_output_tokens=650,
        tier="standard",
        temperature=0.3,
    )
    if (
        isinstance(data, dict)
        and data.get("problem_title")
        and data.get("starter_code")
        and data.get("test_cases")
    ):
        return data, usage
    return _default_coding_problem(company_name, topics, academic_year, priority_topics), usage


async def evaluate_and_next_turn(
    candidate_name: str,
    interviewer_name: str,
    company_name: str,
    company_style_prompt: str,
    topics: list[dict[str, Any]],
    resume_parsed: dict[str, Any],
    session_state: dict[str, Any],
    current_turn: dict[str, Any],
    candidate_answer: str,
    has_completed_coding: bool,
    academic_year: str = "4th Year",
    custom_topics_text: str = "",
    evaluation_weights: dict[str, int] | None = None,
    duration_minutes: int = 45,
    elapsed_minutes: int = 0,
) -> dict[str, Any]:
    """Evaluate answer with campus ramp-up curve and >=80% adherence to custom topics."""
    sys_prompt = build_interviewer_system_instruction(
        interviewer_name, company_name, company_style_prompt, academic_year, evaluation_weights
    )
    cal = get_year_calibration(academic_year)
    turn_num = current_turn["turn_number"]

    if not has_completed_coding and turn_num >= 3:
        recommended_next = "CODING"
    elif has_completed_coding and turn_num >= 5:
        recommended_next = "BEHAVIORAL"
    elif has_completed_coding and turn_num >= 7:
        recommended_next = "CONCLUDE"
    else:
        recommended_next = "TECHNICAL_QA"

    # Natural Ramp-Up Curve: Turn 1=L2, Turns 2-4=L3, Turn 5+=L4 stretch (if L3 >= 7.0)
    if turn_num <= 3:
        target_diff = min(cal["max_diff"], 3)
    else:
        target_diff = min(cal["max_diff"], 4)

    compact_state = compress_session_state(session_state)
    priority_topics = _extract_priority_topics(topics, custom_topics_text)
    compact_resume = compress_resume_context(resume_parsed or {})
    skills_snippet = (
        f"Skills: {json.dumps(compact_resume.get('skills', [])[:6])}. "
        if compact_resume.get("skills")
        else "No resume provided; stick strictly to priority topics. "
    )

    prompt = (
        f"Candidate: {candidate_name} ({academic_year}). "
        f"Priority Topics (>=80% of questions must map here): {json.dumps(priority_topics)}. "
        f"{skills_snippet}"
        f"State: {json.dumps(compact_state)}.\n"
        f"Current Q (Turn {turn_num}, {current_turn['topic_tag']}, L{current_turn['difficulty_level']}): "
        f"{current_turn['ai_question'][:260]}\n"
        f"Answer: {candidate_answer[:700]}\n"
        f"Soft Pacing Guide: {duration_minutes}m target (~{elapsed_minutes}m elapsed). Pace transitions naturally without abruptly terminating.\n"
        f"Target next phase: {recommended_next}. Ramp-up target difficulty: L{target_diff} (cap L{cal['max_diff']}; "
        "if answer is weak <6/10, step down to L2 foundational clarity; only go L4 on Turn 5+ if L3 was strong). "
        "Write ONE concise spoken next question (2-3 sentences, no markdown). "
        'Return JSON: {"score":7.5,"clarity":8.0,"depth":7.0,"gap":"short str or empty",'
        '"note":"1-sentence note","conclude":false,"next_round":"TECHNICAL_QA|CODING|BEHAVIORAL",'
        '"next_topic":"str","next_diff":3,"next_q":"spoken transition and question"}'
    )

    data, usage = await _generate_json_with_usage(
        prompt,
        max_output_tokens=MAX_TOKENS_QA,
        tier="qa",
        system_instruction=sys_prompt,
        temperature=0.4,
    )

    if isinstance(data, dict) and (data.get("next_q") or data.get("ai_question")):
        score = float(data.get("score", 7.0))
        clarity = float(data.get("clarity", score))
        depth = float(data.get("depth", score))
        gap = str(data.get("gap") or "").strip()
        next_round = str(data.get("next_round") or recommended_next)
        if next_round not in {"TECHNICAL_QA", "CODING", "BEHAVIORAL"}:
            next_round = "BEHAVIORAL" if recommended_next == "CONCLUDE" else recommended_next
        should_conclude = bool(data.get("conclude", False)) or recommended_next == "CONCLUDE"
        next_topic = str(data.get("next_topic") or current_turn["topic_tag"])
        raw_diff = int(data.get("next_diff") or target_diff)
        # Enforce year difficulty ceiling and prevent L4+ jumps on early turns or weak answers
        if score < 6.0:
            raw_diff = min(raw_diff, max(cal["min_diff"], current_turn["difficulty_level"] - 1))
        elif turn_num < 4:
            raw_diff = min(raw_diff, 3)
        next_diff = max(cal["min_diff"], min(cal["max_diff"], raw_diff))
        next_q = strip_markdown_for_speech(str(data.get("next_q") or data.get("ai_question")))

        return {
            "evaluation": {
                "score": score,
                "clarity_score": clarity,
                "depth_score": depth,
                "strengths": [],
                "gaps": [gap] if gap else [],
                "notes": str(data.get("note") or ""),
            },
            "should_conclude": should_conclude,
            "next_round_type": next_round,
            "next_topic_tag": next_topic,
            "next_difficulty_level": next_diff,
            "ai_question": next_q,
            "quota_exhausted": False,
            "_usage": usage,
        }

    # Deterministic fallback following the campus ramp-up curve and priority topics
    word_count = len(candidate_answer.split())
    score = 7.5 if word_count >= 25 else (5.5 if word_count >= 10 else 3.5)
    if score < 6.0:
        next_diff = max(cal["min_diff"], current_turn["difficulty_level"] - 1)
    elif turn_num < 4:
        next_diff = min(cal["max_diff"], 3)
    else:
        next_diff = min(cal["max_diff"], 4)

    next_topic = priority_topics[turn_num % len(priority_topics)]

    if recommended_next == "CONCLUDE":
        return {
            "evaluation": {
                "score": score,
                "clarity_score": score,
                "depth_score": score,
                "strengths": ["Completed technical and behavioral checkpoints"],
                "gaps": ["Elaborate further on edge cases"] if score < 7 else [],
                "notes": "Final turn evaluated.",
            },
            "should_conclude": True,
            "next_round_type": "BEHAVIORAL",
            "next_topic_tag": "Wrap-up",
            "next_difficulty_level": next_diff,
            "ai_question": (
                "Okay, fair enough. That covers everything I wanted to evaluate today. "
                "You can go ahead and submit your assessment now."
            ),
            "quota_exhausted": bool(usage.get("quota_exhausted", False)),
            "_usage": usage,
        }

    if recommended_next == "CODING":
        return {
            "evaluation": {
                "score": score,
                "clarity_score": score,
                "depth_score": score,
                "strengths": ["Addressed core concepts"],
                "gaps": [],
                "notes": "Transitioning to coding round.",
            },
            "should_conclude": False,
            "next_round_type": "CODING",
            "next_topic_tag": next_topic,
            "next_difficulty_level": min(cal["max_diff"], 3),
            "ai_question": (
                f"Okay, fair enough. Let's move into a hands-on coding problem aligned with {next_topic}. "
                "I've opened the problem in your editor—read the constraints, write clean code, and run the sample tests before submitting."
            ),
            "quota_exhausted": bool(usage.get("quota_exhausted", False)),
            "_usage": usage,
        }

    if recommended_next == "BEHAVIORAL":
        return {
            "evaluation": {
                "score": score,
                "clarity_score": score,
                "depth_score": score,
                "strengths": ["Engaged with technical follow-up"],
                "gaps": [],
                "notes": "Transitioning to behavioral round.",
            },
            "should_conclude": False,
            "next_round_type": "BEHAVIORAL",
            "next_topic_tag": "Engineering Ownership",
            "next_difficulty_level": min(cal["max_diff"], 3),
            "ai_question": (
                "Alright, let's shift gears to teamwork and ownership. "
                "Tell me about a project challenge or bug where you had to debug under a tight deadline and what you learned."
            ),
            "quota_exhausted": bool(usage.get("quota_exhausted", False)),
            "_usage": usage,
        }

    return {
        "evaluation": {
            "score": score,
            "clarity_score": score,
            "depth_score": score,
            "strengths": ["Clear explanation"],
            "gaps": ["Probe complexity and edge cases"] if score < 7 else [],
            "notes": "Applied depth follow-up.",
        },
        "should_conclude": False,
        "next_round_type": "TECHNICAL_QA",
        "next_topic_tag": next_topic,
        "next_difficulty_level": next_diff,
        "ai_question": (
            f"Okay, fair enough. Moving to {next_topic}—what edge cases or time-complexity trade-offs should we watch out for when implementing it cleanly?"
        ),
        "quota_exhausted": bool(usage.get("quota_exhausted", False)),
        "_usage": usage,
    }


async def review_coding_submission(
    candidate_name: str,
    interviewer_name: str,
    company_name: str,
    company_style_prompt: str,
    problem_title: str,
    problem_statement: str,
    language: str,
    source_code: str,
    passed_count: int,
    total_count: int,
) -> dict[str, Any]:
    """Review submitted code and generate behavioral follow-up (max_output_tokens=220)."""
    sys_prompt = build_interviewer_system_instruction(
        interviewer_name, company_name, company_style_prompt
    )
    prompt = (
        f"Candidate: {candidate_name}. Problem: {problem_title}. Lang: {language}. "
        f"Passed: {passed_count}/{total_count}.\nCode:\n{source_code[:1800]}\n"
        "Give a 2-sentence code review and ask ONE spoken behavioral/production question (no markdown). "
        'Return JSON: {"review":"2 sentences","next_q":"2-3 spoken sentences"}'
    )

    data, usage = await _generate_json_with_usage(
        prompt,
        max_output_tokens=MAX_TOKENS_QA,
        tier="qa",
        system_instruction=sys_prompt,
        temperature=0.35,
    )
    if isinstance(data, dict) and (data.get("next_q") or data.get("ai_question")):
        return {
            "ai_code_review": str(data.get("review") or data.get("ai_code_review") or "Code reviewed."),
            "next_round_type": "BEHAVIORAL",
            "next_topic_tag": "Engineering Ownership",
            "next_difficulty_level": 3,
            "ai_question": strip_markdown_for_speech(str(data.get("next_q") or data.get("ai_question"))),
            "quota_exhausted": False,
            "_usage": usage,
        }

    return {
        "ai_code_review": f"Passed {passed_count}/{total_count} test cases in {language}. Reviewed complexity and edge cases.",
        "next_round_type": "BEHAVIORAL",
        "next_topic_tag": "Engineering Ownership",
        "next_difficulty_level": 3,
        "ai_question": (
            f"Alright, your submission passed {passed_count} out of {total_count} test cases. "
            "Before we wrap up, tell me about a tricky production bug you owned end-to-end and what changed afterward."
        ),
        "quota_exhausted": bool(usage.get("quota_exhausted", False)),
        "_usage": usage,
    }


# ==============================================================================
# 3. FINAL REPORT GENERATION (ONCE PER INTERVIEW, MAX 800 OUTPUT TOKENS)
# ==============================================================================


def build_deterministic_report(
    candidate_name: str,
    company_name: str,
    topics: list[dict[str, Any]],
    turns: list[dict[str, Any]],
    coding_submissions: list[dict[str, Any]],
    oa_state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build final evaluation report deterministically in Python (0 LLM tokens)."""
    answered = [t for t in turns if t.get("candidate_answer")]
    tech_scores = [
        float(t.get("ai_evaluation_json", {}).get("score", 6.0)) * 10
        for t in answered
        if t.get("round_type") == "TECHNICAL_QA"
    ]
    comm_scores = [
        float(t.get("ai_evaluation_json", {}).get("clarity_score", 6.5)) * 10
        for t in answered
    ]
    coding_scores = [
        (sub["passed_count"] / max(1, sub["total_count"])) * 100
        for sub in coding_submissions
    ]

    oa_submitted = bool((oa_state or {}).get("oa_submitted"))
    if oa_submitted and not tech_scores:
        technical_score = round(float((oa_state or {}).get("mcq_accuracy") or 60.0), 1)
    else:
        technical_score = round(sum(tech_scores) / len(tech_scores), 1) if tech_scores else 60.0

    communication_score = (
        round(sum(comm_scores) / len(comm_scores), 1)
        if comm_scores
        else (round(float((oa_state or {}).get("mcq_accuracy") or 65.0), 1) if oa_submitted else 65.0)
    )
    if coding_scores:
        coding_score = round(sum(coding_scores) / len(coding_scores), 1)
    elif oa_submitted:
        coding_score = round(float((oa_state or {}).get("coding_score") or 50.0), 1)
    else:
        coding_score = 50.0

    readiness = round(0.45 * technical_score + 0.35 * coding_score + 0.20 * communication_score, 1)

    topic_map: dict[str, list[float]] = {}
    for t in answered:
        tag = t.get("topic_tag", "General")
        sc = float(t.get("ai_evaluation_json", {}).get("score", 6.0)) * 10
        topic_map.setdefault(tag, []).append(sc)

    strong, weak = [], []
    for tag, vals in topic_map.items():
        avg = round(sum(vals) / len(vals), 1)
        if avg >= 70:
            strong.append({"topic": tag, "score": avg, "evidence": "Solid conceptual clarity."})
        else:
            weak.append({"topic": tag, "score": avg, "gap": "Needs deeper edge-case & complexity depth."})

    if not strong and topics:
        strong.append({"topic": topics[0]["topic"], "score": technical_score, "evidence": "Baseline familiarity."})
    if not weak and len(topics) > 1:
        weak.append({"topic": topics[-1]["topic"], "score": max(40.0, technical_score - 15), "gap": "Limited production trade-off depth."})

    return {
        "readiness_score": readiness,
        "technical_score": technical_score,
        "coding_score": coding_score,
        "communication_score": communication_score,
        "strong_topics_json": strong,
        "weak_topics_json": weak,
        "executive_summary": (
            f"{candidate_name} completed {len(answered)} interview turns and {len(coding_submissions)} coding submission(s) "
            f"for {company_name}, achieving a readiness score of {readiness}/100."
        ),
        "recommendations_json": [
            "Practice edge-case verification and time/space complexity analysis.",
            "Articulate scaling bottlenecks clearly for high-concurrency systems.",
            "Use structured STAR framing for behavioral ownership stories.",
        ],
    }


async def generate_final_report(
    candidate_name: str,
    company_name: str,
    topics: list[dict[str, Any]],
    turns: list[dict[str, Any]],
    coding_submissions: list[dict[str, Any]],
    evaluation_weights: dict[str, int] | None = None,
    oa_state: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Synthesize compressed turn evaluations and coding metrics (max_output_tokens=800)."""
    w = evaluation_weights or {"dsa": 40, "cs_fundamentals": 25, "system_design": 20, "behavioral": 15}
    compact_turns = [
        {
            "n": t.get("turn_number"),
            "r": t.get("round_type"),
            "t": t.get("topic_tag"),
            "d": t.get("difficulty_level"),
            "sc": (t.get("ai_evaluation_json") or {}).get("score"),
            "note": str((t.get("ai_evaluation_json") or {}).get("notes", ""))[:90],
        }
        for t in turns
        if t.get("candidate_answer")
    ]
    compact_subs = [
        {
            "title": s.get("problem_title"),
            "lang": s.get("language"),
            "pass": f"{s.get('passed_count')}/{s.get('total_count')}",
            "rev": str(s.get("ai_code_review", ""))[:120],
        }
        for s in coding_submissions
    ]

    prompt = (
        f"Hiring report for {candidate_name} ({company_name}, Weights: {json.dumps(w)}). "
        f"Turns: {json.dumps(compact_turns)[:3000]}. "
        f"Coding: {json.dumps(compact_subs)[:1000]}.\n"
        'Return JSON: {"readiness_score":75,"technical_score":76,"coding_score":80,"communication_score":78,'
        '"strong_topics_json":[{"topic":"str","score":85,"evidence":"short str"}],'
        '"weak_topics_json":[{"topic":"str","score":50,"gap":"short str"}],'
        '"executive_summary":"3 concise sentences","recommendations_json":["str","str","str"]}'
    )

    data, usage = await _generate_json_with_usage(
        prompt,
        max_output_tokens=MAX_TOKENS_REPORT,
        tier="standard",
        temperature=0.2,
    )
    if isinstance(data, dict) and "readiness_score" in data:
        return (
            {
                "readiness_score": round(float(data.get("readiness_score", 0)), 1),
                "technical_score": round(float(data.get("technical_score", 0)), 1),
                "coding_score": round(float(data.get("coding_score", 0)), 1),
                "communication_score": round(float(data.get("communication_score", 0)), 1),
                "strong_topics_json": data.get("strong_topics_json") or [],
                "weak_topics_json": data.get("weak_topics_json") or [],
                "executive_summary": str(data.get("executive_summary") or ""),
                "recommendations_json": data.get("recommendations_json") or [],
            },
            usage,
        )

    return (
        build_deterministic_report(
            candidate_name=candidate_name,
            company_name=company_name,
            topics=topics,
            turns=turns,
            coding_submissions=coding_submissions,
            oa_state=oa_state,
        ),
        usage,
    )


def _default_coding_problem(
    company_name: str,
    topics: list[dict[str, Any]],
    academic_year: str = "4th Year",
    priority_topics: list[str] | None = None,
) -> dict[str, Any]:
    """Realistic campus placement fallback coding problem (2 visible + 3 hidden edge tests)."""
    focus = priority_topics[0] if priority_topics else "Arrays & Hashing"
    if academic_year == "2nd Year":
        return {
            "problem_title": f"First Non-Repeating Element ({focus})",
            "problem_statement": (
                f"For the {company_name} 2nd-Year assessment, read an integer N followed by N space-separated integers. "
                "Print the first integer in the array that appears exactly once, or -1 if every element repeats.\n\n"
                "Input Format:\nLine 1: N\nLine 2: N space-separated integers\n\n"
                "Output Format:\nSingle integer."
            ),
            "constraints": ["1 <= N <= 10^5", "-10^9 <= nums[i] <= 10^9", "Target Time: O(N)"],
            "examples": [
                {"input": "5\n4 5 1 2 4", "output": "5"},
                {"input": "4\n2 2 3 3", "output": "-1"},
            ],
            "starter_code": {
                "python": (
                    "import sys\n\n"
                    "def solve():\n"
                    "    data = sys.stdin.read().split()\n"
                    "    if not data: return\n"
                    "    n = int(data[0])\n"
                    "    nums = list(map(int, data[1:1+n]))\n"
                    "    # TODO: Print first unique integer or -1\n"
                    "    print(-1)\n\n"
                    "if __name__ == '__main__':\n"
                    "    solve()\n"
                ),
                "cpp": (
                    "#include <iostream>\n#include <vector>\n#include <unordered_map>\nusing namespace std;\n"
                    "int main() {\n"
                    "    int n; if (!(cin >> n)) return 0;\n"
                    "    vector<long long> nums(n); for (int i=0;i<n;++i) cin >> nums[i];\n"
                    "    cout << -1 << endl;\n"
                    "    return 0;\n"
                    "}\n"
                ),
                "java": (
                    "import java.util.*;\npublic class Main {\n"
                    "    public static void main(String[] args) {\n"
                    "        Scanner sc = new Scanner(System.in);\n"
                    "        if (!sc.hasNextInt()) return;\n"
                    "        int n = sc.nextInt();\n"
                    "        long[] nums = new long[n];\n"
                    "        for (int i=0;i<n;i++) nums[i] = sc.nextLong();\n"
                    "        System.out.println(-1);\n"
                    "    }\n}\n"
                ),
            },
            "test_cases": [
                {"input": "5\n4 5 1 2 4", "expected_output": "5", "is_hidden": False},
                {"input": "4\n2 2 3 3", "expected_output": "-1", "is_hidden": False},
                {"input": "1\n99", "expected_output": "99", "is_hidden": True},
                {"input": "6\n-1 -1 0 5 5 0", "expected_output": "-1", "is_hidden": True},
                {"input": "6\n7 8 9 7 8 10", "expected_output": "9", "is_hidden": True},
            ],
        }

    return {
        "problem_title": "Subarray Sum Equals K (Campus Placement)",
        "problem_statement": (
            f"As part of the {company_name} ({academic_year}) screening on {focus}, read an integer N and target K, "
            "followed by N space-separated integers. "
            "Print the total number of contiguous subarrays summing exactly to K.\n\n"
            "Input Format:\nLine 1: N K\nLine 2: N space-separated integers\n\n"
            "Output Format:\nSingle integer count."
        ),
        "constraints": [
            "1 <= N <= 10^5",
            "-10^4 <= nums[i] <= 10^4",
            "-10^9 <= K <= 10^9",
            "Target Time Complexity: O(N)",
        ],
        "examples": [
            {"input": "3 2\n1 1 1", "output": "2"},
            {"input": "3 3\n1 2 3", "output": "2"},
        ],
        "starter_code": {
            "python": (
                "import sys\n\n"
                "def solve():\n"
                "    data = sys.stdin.read().split()\n"
                "    if not data:\n"
                "        return\n"
                "    n, k = int(data[0]), int(data[1])\n"
                "    nums = list(map(int, data[2:2+n]))\n"
                "    # TODO: Return count of contiguous subarrays summing to k in O(N)\n"
                "    print(0)\n\n"
                "if __name__ == '__main__':\n"
                "    solve()\n"
            ),
            "cpp": (
                "#include <iostream>\n"
                "#include <vector>\n"
                "#include <unordered_map>\n"
                "using namespace std;\n\n"
                "int main() {\n"
                "    int n; long long k;\n"
                "    if (!(cin >> n >> k)) return 0;\n"
                "    vector<long long> nums(n);\n"
                "    for (int i = 0; i < n; ++i) cin >> nums[i];\n"
                "    // TODO: Compute count of contiguous subarrays summing to k\n"
                "    cout << 0 << endl;\n"
                "    return 0;\n"
                "}\n"
            ),
            "java": (
                "import java.util.*;\n\n"
                "public class Main {\n"
                "    public static void main(String[] args) {\n"
                "        Scanner sc = new Scanner(System.in);\n"
                "        if (!sc.hasNextInt()) return;\n"
                "        int n = sc.nextInt();\n"
                "        long k = sc.nextLong();\n"
                "        long[] nums = new long[n];\n"
                "        for (int i = 0; i < n; i++) nums[i] = sc.nextLong();\n"
                "        // TODO: Compute count of contiguous subarrays summing to k\n"
                "        System.out.println(0);\n"
                "    }\n"
                "}\n"
            ),
        },
        "test_cases": [
            {"input": "3 2\n1 1 1", "expected_output": "2", "is_hidden": False},
            {"input": "3 3\n1 2 3", "expected_output": "2", "is_hidden": False},
            {"input": "5 0\n1 -1 1 -1 0", "expected_output": "7", "is_hidden": True},
            {"input": "4 -2\n-1 -1 1 -2", "expected_output": "3", "is_hidden": True},
            {"input": "1 5\n5", "expected_output": "1", "is_hidden": True},
        ],
    }


# ==============================================================================
# 4. SINGLE-CALL OA EXAM GENERATOR (MAX 1200 OUTPUT TOKENS)
# ==============================================================================


def _normalize_mcq_category(raw_cat: str) -> str:
    """Normalize MCQ category strictly to QUANT, REASONING, or TECHNICAL."""
    cat = (raw_cat or "").strip().upper()
    if any(k in cat for k in ("QUANT", "APTITUDE", "MATH", "NUMERICAL", "PROBABILITY")):
        return "QUANT"
    if any(k in cat for k in ("REASON", "LOGIC", "PUZZLE", "SERIES", "SYLLOGISM", "BLOOD", "SEATING")):
        return "REASONING"
    return "TECHNICAL"


def _enforce_oa_distribution(
    exam_data: dict[str, Any],
    oa_pattern: str,
    fallback_exam: dict[str, Any],
) -> dict[str, Any]:
    """Guarantee Campus Standard OA includes QUANT + REASONING + TECHNICAL MCQs."""
    raw_mcqs = [dict(q) for q in (exam_data.get("mcqs") or []) if isinstance(q, dict)]
    for q in raw_mcqs:
        q["category"] = (
            "TECHNICAL"
            if oa_pattern == "PRODUCT_TECH"
            else _normalize_mcq_category(str(q.get("category", "")))
        )

    if oa_pattern == "PRODUCT_TECH":
        for idx, q in enumerate(raw_mcqs, start=1):
            q["id"] = f"q{idx}"
        exam_data["mcqs"] = raw_mcqs
        exam_data["oa_pattern"] = "PRODUCT_TECH"
        return exam_data

    quant = [q for q in raw_mcqs if q["category"] == "QUANT"]
    reasoning = [q for q in raw_mcqs if q["category"] == "REASONING"]
    tech = [q for q in raw_mcqs if q["category"] == "TECHNICAL"]

    fb_mcqs = list(fallback_exam.get("mcqs") or [])
    fb_quant = [dict(q) for q in fb_mcqs if q.get("category") == "QUANT"]
    fb_reason = [dict(q) for q in fb_mcqs if q.get("category") == "REASONING"]
    fb_tech = [dict(q) for q in fb_mcqs if q.get("category") == "TECHNICAL"]

    # If Gemini skipped Quant or Reasoning (e.g. returned 100% technical), enforce balanced mix
    if len(quant) < 3:
        needed = 4 - len(quant)
        quant.extend(fb_quant[:needed])
    if len(reasoning) < 3:
        needed = 3 - len(reasoning)
        reasoning.extend(fb_reason[:needed])
    if len(tech) < 2:
        needed = 3 - len(tech)
        tech.extend(fb_tech[:needed])

    final_mcqs = quant[:4] + reasoning[:4] + tech[:4]
    for idx, q in enumerate(final_mcqs, start=1):
        q["id"] = f"q{idx}"

    exam_data["mcqs"] = final_mcqs
    exam_data["oa_pattern"] = "CAMPUS_STANDARD"
    return exam_data


async def generate_oa_exam(
    company_name: str,
    company_style_prompt: str,
    custom_notes: str,
    topics: list[dict[str, Any]],
    academic_year: str = "4th Year",
    custom_topics_text: str = "",
    oa_pattern: str = "CAMPUS_STANDARD",
    oa_section_mix: str = "",
) -> tuple[dict[str, Any], dict[str, int]]:
    """Generate all OA Exam MCQs + 2 Coding/Debugging problems in ONE call."""
    priority_topics = _extract_priority_topics(topics, custom_topics_text)
    cal = get_year_calibration(academic_year)
    effective_pattern = (
        "PRODUCT_TECH"
        if (oa_pattern == "PRODUCT_TECH" or (not oa_pattern and oa_section_mix == "PURE_TECH"))
        else "CAMPUS_STANDARD"
    )

    if effective_pattern == "PRODUCT_TECH":
        mcq_instruction = (
            "- 8 Section A MCQs (100% TECHNICAL — Code Output Prediction, Pseudo-code, Complexity, "
            "OS/DBMS/DSA/OOP mapped >=80% to priority topics), ALL with category=\"TECHNICAL\".\n"
        )
        cat_enum = "TECHNICAL"
    else:
        mcq_instruction = (
            "- 10 Section A MCQs with STRICT sectional split:\n"
            "  * 4 category=\"QUANT\" (35-40%): Percentages, Profit & Loss, Ratio & Proportion, Time & Work, "
            "Time/Speed/Distance, CI/SI, Probability/P&C, or Number System/HCF-LCM.\n"
            "  * 3 category=\"REASONING\" (30-35%): Number/Letter Series, Coding-Decoding, Blood Relations, "
            "Direction Sense, Seating Arrangement, or Syllogisms.\n"
            "  * 3 category=\"TECHNICAL\" (30%): Code output prediction, pseudo-code, and CS core (OS/DBMS/DSA/OOP) mapped to priority topics.\n"
        )
        cat_enum = "QUANT|REASONING|TECHNICAL"

    prompt = (
        f"Generate ONE complete Online Assessment (OA) for {company_name} ({academic_year}, {cal['coding_level']}). "
        f"Style: {company_style_prompt[:140]}. Notes: {custom_notes[:140]}. "
        f"Priority Technical Topics (>=80% for TECHNICAL items): {json.dumps(priority_topics[:6])}.\n"
        "Include:\n"
        + mcq_instruction
        + "- 2 Section B problems (1 CODING + 1 DEBUGGING 'Fix the Bug' with broken starter_code), each reading stdin and printing stdout, with 2 visible + 2 hidden test_cases.\n"
        f'Return strict JSON: {{"mcqs":[{{"id":"q1","category":"{cat_enum}","topic":"str","question":"str","options":["A","B","C","D"],"correct_index":0,"explanation":"str"}}],'
        '"coding_problems":[{"id":"p1","problem_type":"CODING|DEBUGGING","problem_title":"str","problem_statement":"str","constraints":["str"],'
        '"examples":[{"input":"str","output":"str"}],"starter_code":{"python":"str","cpp":"str","java":"str"},'
        '"test_cases":[{"input":"str","expected_output":"str","is_hidden":false}]}]}'
    )

    fallback = _default_oa_exam(company_name, academic_year, priority_topics, effective_pattern)
    data, usage = await _generate_json_with_usage(
        prompt,
        max_output_tokens=1800,
        tier="standard",
        temperature=0.25,
    )
    if (
        isinstance(data, dict)
        and isinstance(data.get("mcqs"), list)
        and len(data["mcqs"]) >= 3
        and isinstance(data.get("coding_problems"), list)
        and len(data["coding_problems"]) >= 1
    ):
        return _enforce_oa_distribution(data, effective_pattern, fallback), usage

    return fallback, usage


def _default_oa_exam(
    company_name: str,
    academic_year: str,
    priority_topics: list[str],
    oa_pattern: str = "CAMPUS_STANDARD",
) -> dict[str, Any]:
    """Deterministic campus-calibrated OA exam fallback (6 MCQs + 1 Coding + 1 Debugging)."""
    focus = priority_topics[0] if priority_topics else "Data Structures & Algorithms"
    coding_prob = _default_coding_problem(company_name, [], academic_year, priority_topics)
    coding_prob["id"] = "p1"
    coding_prob["problem_type"] = "CODING"

    debug_prob = {
        "id": "p2",
        "problem_type": "DEBUGGING",
        "problem_title": f"Fix the Bug: Balanced Window Maximum ({focus})",
        "problem_statement": (
            f"For the {company_name} ({academic_year}) debugging check, the starter code intends to read N followed by N integers "
            "and print the maximum element in the array (handling negative numbers properly). "
            "Fix the initialization bug in the starter code so all edge cases pass."
        ),
        "constraints": ["1 <= N <= 10^5", "-10^9 <= nums[i] <= 10^9", "Target Time: O(N)"],
        "examples": [
            {"input": "4\n3 7 2 5", "output": "7"},
            {"input": "3\n-5 -2 -9", "output": "-2"},
        ],
        "starter_code": {
            "python": (
                "import sys\n\n"
                "def solve():\n"
                "    data = sys.stdin.read().split()\n"
                "    if not data: return\n"
                "    n = int(data[0])\n"
                "    nums = list(map(int, data[1:1+n]))\n"
                "    # BUG: Fails when all numbers are negative!\n"
                "    best = 0\n"
                "    for x in nums:\n"
                "        if x > best:\n"
                "            best = x\n"
                "    print(best)\n\n"
                "if __name__ == '__main__':\n"
                "    solve()\n"
            ),
            "cpp": (
                "#include <iostream>\n#include <vector>\nusing namespace std;\n"
                "int main() {\n"
                "    int n; if (!(cin >> n)) return 0;\n"
                "    vector<long long> nums(n); for (int i=0;i<n;++i) cin >> nums[i];\n"
                "    long long best = 0; // BUG: fails for all-negative arrays\n"
                "    for (long long x : nums) if (x > best) best = x;\n"
                "    cout << best << endl;\n"
                "    return 0;\n"
                "}\n"
            ),
            "java": (
                "import java.util.*;\npublic class Main {\n"
                "    public static void main(String[] args) {\n"
                "        Scanner sc = new Scanner(System.in);\n"
                "        if (!sc.hasNextInt()) return;\n"
                "        int n = sc.nextInt();\n"
                "        long best = 0; // BUG: fails for all-negative arrays\n"
                "        for (int i=0;i<n;i++) { long x = sc.nextLong(); if (x > best) best = x; }\n"
                "        System.out.println(best);\n"
                "    }\n}\n"
            ),
        },
        "test_cases": [
            {"input": "4\n3 7 2 5", "expected_output": "7", "is_hidden": False},
            {"input": "3\n-5 -2 -9", "expected_output": "-2", "is_hidden": False},
            {"input": "1\n-1000000000", "expected_output": "-1000000000", "is_hidden": True},
            {"input": "5\n0 -1 -2 -3 -4", "expected_output": "0", "is_hidden": True},
        ],
    }

    tech_mcqs = [
        {
            "id": "t1",
            "category": "TECHNICAL",
            "topic": focus,
            "question": "In Python, what is the output of: x = [1, 2, 3]; y = x; y.append(4); print(len(x), x is y)?",
            "options": ["3 False", "4 True", "4 False", "3 True"],
            "correct_index": 1,
            "explanation": "y references the same list object as x, so appending via y mutates x.",
        },
        {
            "id": "t2",
            "category": "TECHNICAL",
            "topic": "DBMS & Indexing",
            "question": "Which data structure do relational databases like PostgreSQL primarily use for default B-Tree indexes to support range queries efficiently?",
            "options": ["Hash Table", "B+ Tree", "Adjacency List", "Trie"],
            "correct_index": 1,
            "explanation": "B+ Trees keep sorted keys in linked leaf nodes for fast O(log N) lookups and range scans.",
        },
        {
            "id": "t3",
            "category": "TECHNICAL",
            "topic": "Operating Systems",
            "question": "Which of the following is NOT one of the four Coffman conditions required for a deadlock to occur?",
            "options": ["Mutual Exclusion", "Hold and Wait", "Preemption", "Circular Wait"],
            "correct_index": 2,
            "explanation": "Deadlock requires NO Preemption (resources cannot be forcibly taken away).",
        },
        {
            "id": "t4",
            "category": "TECHNICAL",
            "topic": "Data Structures",
            "question": "What is the worst-case time complexity of searching for a key in a balanced Binary Search Tree (AVL/Red-Black) with N nodes?",
            "options": ["O(1)", "O(log N)", "O(N)", "O(N log N)"],
            "correct_index": 1,
            "explanation": "Self-balancing BSTs maintain O(log N) height in the worst case.",
        },
        {
            "id": "t5",
            "category": "TECHNICAL",
            "topic": "Computer Networks",
            "question": "Which step completes the TCP 3-way handshake before application data is exchanged?",
            "options": ["SYN from client", "SYN-ACK from server", "ACK from client", "FIN-ACK from server"],
            "correct_index": 2,
            "explanation": "TCP 3-way handshake proceeds as SYN -> SYN-ACK -> ACK.",
        },
        {
            "id": "t6",
            "category": "TECHNICAL",
            "topic": "OOP & Runtime Dispatch",
            "question": "In Java/C++, what happens when a Base reference pointing to a Derived object invokes an overridden virtual method?",
            "options": ["Compile-time Base method runs", "Runtime Derived override runs", "NullPointerException", "Static block runs"],
            "correct_index": 1,
            "explanation": "Dynamic dispatch resolves overridden instance methods using the runtime object type.",
        },
    ]

    if oa_pattern == "PRODUCT_TECH":
        mcqs = tech_mcqs
        for idx, q in enumerate(mcqs, start=1):
            q["id"] = f"q{idx}"
        return {"mcqs": mcqs, "coding_problems": [coding_prob, debug_prob], "oa_pattern": "PRODUCT_TECH"}

    quant_mcqs = [
        {
            "id": "q1",
            "category": "QUANT",
            "topic": "Profit & Loss",
            "question": "A laptop is marked 25% above its cost price of Rs. 40,000 and sold after a 12% discount. What is the net profit percentage?",
            "options": ["8%", "10%", "12%", "13%"],
            "correct_index": 1,
            "explanation": "Marked price = 50,000; selling price = 50,000 x 0.88 = 44,000 -> 10% profit.",
        },
        {
            "id": "q2",
            "category": "QUANT",
            "topic": "Time & Work",
            "question": "Developer A can finish a sprint module in 12 days and Developer B in 18 days. Working together, in how many days will they finish 50% of the work?",
            "options": ["3.2 days", "3.6 days", "4.5 days", "7.2 days"],
            "correct_index": 1,
            "explanation": "Combined rate = 1/12 + 1/18 = 5/36 per day -> half work takes (1/2)/(5/36) = 3.6 days.",
        },
        {
            "id": "q3",
            "category": "QUANT",
            "topic": "Time, Speed & Distance",
            "question": "A 180-meter train crosses a signal pole in 9 seconds. How many seconds will it take to cross a 220-meter platform at the same speed?",
            "options": ["18 sec", "20 sec", "22 sec", "24 sec"],
            "correct_index": 1,
            "explanation": "Speed = 180/9 = 20 m/s. Total distance = 180 + 220 = 400 m -> 400/20 = 20 sec.",
        },
        {
            "id": "q4",
            "category": "QUANT",
            "topic": "Probability & P&C",
            "question": "Two fair 6-sided dice are rolled simultaneously. What is the probability that the sum is a prime number?",
            "options": ["5/12", "7/18", "1/2", "13/36"],
            "correct_index": 0,
            "explanation": "Prime sums (2,3,5,7,11) occur in 1 + 2 + 4 + 6 + 2 = 15 out of 36 outcomes -> 15/36 = 5/12.",
        },
    ]

    reasoning_mcqs = [
        {
            "id": "q5",
            "category": "REASONING",
            "topic": "Number Series",
            "question": "Find the missing number in the series: 7, 15, 31, 63, ?, 255",
            "options": ["125", "127", "129", "131"],
            "correct_index": 1,
            "explanation": "Each term follows (prev x 2) + 1: 63 x 2 + 1 = 127.",
        },
        {
            "id": "q6",
            "category": "REASONING",
            "topic": "Blood Relations",
            "question": "Pointing to a photograph, Ravi says, 'He is the only son of my grandfather's only daughter.' How is the person in the photograph related to Ravi (assuming Ravi is male)?",
            "options": ["Uncle", "Cousin", "Self (Ravi) or Brother", "Father"],
            "correct_index": 2,
            "explanation": "Grandfather's only daughter is Ravi's mother (or aunt); her only son can be Ravi himself (or brother/cousin depending on sibling).",
        },
        {
            "id": "q7",
            "category": "REASONING",
            "topic": "Coding-Decoding & Syllogism",
            "question": "If 'STACK' is coded as 'TUBDL' in a cipher, how is 'QUEUE' coded using the exact same rule?",
            "options": ["RVFVF", "RVFVG", "SUFVF", "QVFVF"],
            "correct_index": 0,
            "explanation": "Each letter shifts +1 alphabetically: Q->R, U->V, E->F, U->V, E->F.",
        },
    ]

    mcqs = quant_mcqs + reasoning_mcqs + tech_mcqs[:3]
    for idx, q in enumerate(mcqs, start=1):
        q["id"] = f"q{idx}"

    return {"mcqs": mcqs, "coding_problems": [coding_prob, debug_prob], "oa_pattern": "CAMPUS_STANDARD"}
