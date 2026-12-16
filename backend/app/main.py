"""FastAPI entry point, CORS setup, and idempotent startup seeder."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password
from app.config import get_settings
from app.database import AsyncSessionLocal, init_db
from app.models import Admin, CompanyProfile, Curriculum
from app.routers import admin, candidate, health

SEED_COMPANIES = [
    {
        "name": "Google",
        "style_prompt": "Focus on algorithmic optimality, clean asymptotics, edge-case rigor, and first-principles clarity.",
        "dsa_weight": 50,
        "cs_fundamentals_weight": 20,
        "system_design_weight": 20,
        "behavioral_weight": 10,
    },
    {
        "name": "Microsoft",
        "style_prompt": "Balance solid problem-solving with clean OOP design, concurrency safety, debugging intuition, and collaborative growth mindset.",
        "dsa_weight": 40,
        "cs_fundamentals_weight": 25,
        "system_design_weight": 20,
        "behavioral_weight": 15,
    },
    {
        "name": "Amazon",
        "style_prompt": "Combine scalable backend design, pragmatic trade-offs, and deep ownership/Leadership Principles behavioral probing.",
        "dsa_weight": 35,
        "cs_fundamentals_weight": 20,
        "system_design_weight": 25,
        "behavioral_weight": 20,
    },
    {
        "name": "Goldman Sachs",
        "style_prompt": "Emphasize low-latency systems, strong data structures, memory layout, concurrency, SQL/ACID guarantees, and precision under pressure.",
        "dsa_weight": 40,
        "cs_fundamentals_weight": 30,
        "system_design_weight": 15,
        "behavioral_weight": 15,
    },
    {
        "name": "Nvidia",
        "style_prompt": "Probe systems programming, OS internals, memory hierarchy, parallelism, C++/Python performance, and hardware-aware thinking.",
        "dsa_weight": 35,
        "cs_fundamentals_weight": 40,
        "system_design_weight": 15,
        "behavioral_weight": 10,
    },
    {
        "name": "Meta",
        "style_prompt": "Fast-paced problem solving with two-pointer/graph fluency, clean bug-free coding speed, and product-scale architecture.",
        "dsa_weight": 45,
        "cs_fundamentals_weight": 15,
        "system_design_weight": 25,
        "behavioral_weight": 15,
    },
    {
        "name": "Uber",
        "style_prompt": "Focus on real-time distributed systems, geospatial/graph workloads, concurrency, caching, and fault-tolerant APIs.",
        "dsa_weight": 35,
        "cs_fundamentals_weight": 20,
        "system_design_weight": 30,
        "behavioral_weight": 15,
    },
    {
        "name": "General SWE",
        "style_prompt": "Well-rounded product engineering assessment spanning core DSA, OS/DBMS/Networks fundamentals, practical coding, and ownership.",
        "dsa_weight": 35,
        "cs_fundamentals_weight": 30,
        "system_design_weight": 20,
        "behavioral_weight": 15,
    },
]

SEED_CURRICULA = [
    {
        "title": "Data Structures & Algorithms (DSA)",
        "raw_source_text": "Arrays, Hashing, Sliding Window, Linked Lists, Stacks & Queues, Trees & BST, Graphs (BFS/DFS/Shortest Path), Dynamic Programming, Heaps & Tries.",
        "parsed_topics_json": [
            {"topic": "Arrays, Hashing & Sliding Window", "subtopics": ["Prefix Sums", "Two Pointers", "HashMap Collisions"], "weight": 25, "sample_focus": "O(N) optimization and trade-offs between time and space."},
            {"topic": "Trees, Graphs & Traversals", "subtopics": ["BFS/DFS", "Topological Sort", "Cycle Detection", "BST Invariants"], "weight": 30, "sample_focus": "Graph modeling, recursion depth, and iterative vs recursive traversals."},
            {"topic": "Dynamic Programming & Greedy", "subtopics": ["Memoization", "Tabulation", "Interval Scheduling"], "weight": 25, "sample_focus": "State transition formulation and space optimization."},
            {"topic": "Heaps, Stacks & Queues", "subtopics": ["Priority Queues", "Monotonic Stack", "LRU Cache"], "weight": 20, "sample_focus": "Real-time top-K streaming and cache eviction mechanics."},
        ],
    },
    {
        "title": "Operating Systems (OS)",
        "raw_source_text": "Processes vs Threads, CPU Scheduling, Mutex/Semaphores, Deadlocks, Virtual Memory, Paging, Context Switching, File Systems.",
        "parsed_topics_json": [
            {"topic": "Processes, Threads & Scheduling", "subtopics": ["Context Switch", "Thread Pools", "CFS", "Starvation"], "weight": 30, "sample_focus": "User vs kernel threads and scheduling trade-offs."},
            {"topic": "Concurrency & Deadlocks", "subtopics": ["Mutex vs Semaphore", "Race Conditions", "Coffman Conditions", "Lock Ordering"], "weight": 35, "sample_focus": "Preventing deadlocks and race conditions in multi-threaded services."},
            {"topic": "Memory Management & Paging", "subtopics": ["Virtual Memory", "TLB", "Page Faults", "Thrashing"], "weight": 35, "sample_focus": "How virtual-to-physical translation affects latency."},
        ],
    },
    {
        "title": "Database Management Systems (DBMS)",
        "raw_source_text": "Normalization, B+ Tree Indexing, Query Optimization, ACID Transactions, Isolation Levels, MVCC, Sharding & Replication.",
        "parsed_topics_json": [
            {"topic": "Indexing & Query Execution", "subtopics": ["B+ Trees", "Composite Indexes", "Covering Index", "EXPLAIN Plans"], "weight": 35, "sample_focus": "Designing indexes for read-heavy vs write-heavy tables."},
            {"topic": "Transactions & Isolation Levels", "subtopics": ["ACID", "Dirty/Phantom Reads", "MVCC", "2PL vs Optimistic Locking"], "weight": 35, "sample_focus": "Handling concurrent financial or inventory updates safely."},
            {"topic": "Schema Design & Scaling", "subtopics": ["Normalization vs Denormalization", "Partitioning", "Read Replicas"], "weight": 30, "sample_focus": "Relational modeling and scaling bottlenecks."},
        ],
    },
    {
        "title": "Computer Networks",
        "raw_source_text": "TCP vs UDP, 3-Way Handshake, HTTP/1.1 vs HTTP/2 vs HTTP/3, TLS/SSL Handshake, DNS Resolution, Load Balancing, CDNs.",
        "parsed_topics_json": [
            {"topic": "Transport Layer (TCP/UDP)", "subtopics": ["3-Way Handshake", "Congestion Control", "Flow Control", "TIME_WAIT"], "weight": 35, "sample_focus": "Diagnosing packet loss, latency spikes, and connection pooling."},
            {"topic": "Application Protocols & TLS", "subtopics": ["HTTP/2 Multiplexing", "REST vs gRPC", "TLS Handshake", "WebSockets"], "weight": 35, "sample_focus": "End-to-end request lifecycle and secure transport."},
            {"topic": "DNS, Proxies & Load Balancing", "subtopics": ["Anycast DNS", "L4 vs L7 Load Balancers", "Consistent Hashing"], "weight": 30, "sample_focus": "Routing traffic reliably at scale."},
        ],
    },
    {
        "title": "Object-Oriented Programming (OOP)",
        "raw_source_text": "SOLID Principles, Encapsulation, Inheritance vs Composition, Polymorphism, Design Patterns (Factory, Strategy, Observer, Singleton), Memory Lifecycle.",
        "parsed_topics_json": [
            {"topic": "SOLID Principles & Clean Design", "subtopics": ["Single Responsibility", "Dependency Inversion", "Interface Segregation"], "weight": 35, "sample_focus": "Refactoring tightly coupled modules into extensible abstractions."},
            {"topic": "Composition, Polymorphism & Patterns", "subtopics": ["Strategy Pattern", "Factory", "Observer", "Composition over Inheritance"], "weight": 40, "sample_focus": "Choosing practical design patterns without over-engineering."},
            {"topic": "Runtime & Memory Semantics", "subtopics": ["Virtual Dispatch", "Garbage Collection vs RAII", "Immutability"], "weight": 25, "sample_focus": "Language-level object lifecycle and thread safety."},
        ],
    },
    {
        "title": "System Design & Core CS Placement Track",
        "raw_source_text": "DSA, OS Concurrency, DBMS Indexing & ACID, Computer Networks, Distributed Caching, Rate Limiting, Message Queues, High-Level Architecture.",
        "parsed_topics_json": [
            {"topic": "Data Structures & Algorithmic Efficiency", "subtopics": ["Hash Maps", "Graphs", "Prefix Sums", "Sliding Window"], "weight": 30, "sample_focus": "Writing optimal O(N) / O(N log N) production code."},
            {"topic": "Databases & Caching", "subtopics": ["SQL Indexing", "ACID vs BASE", "Redis Cache-Aside", "Write-Through"], "weight": 25, "sample_focus": "Preventing cache stampedes and hot-key bottlenecks."},
            {"topic": "OS Concurrency & Networking", "subtopics": ["Thread Safety", "TCP/HTTP Lifecycle", "Connection Pools"], "weight": 20, "sample_focus": "Full-stack request handling from socket to database."},
            {"topic": "Scalable Architecture & Trade-offs", "subtopics": ["Rate Limiter", "Async Queues", "Idempotency", "Horizontal Scaling"], "weight": 25, "sample_focus": "Designing resilient services under 10x traffic spikes."},
        ],
    },
]


async def seed_initial_data(db: AsyncSession) -> None:
    """Idempotently seed Admin user, Company Profiles, and Preset Curricula."""
    settings = get_settings()

    # 1. Admin account
    admin_email = settings.ADMIN_EMAIL.lower().strip()
    existing_admin = (
        await db.execute(select(Admin).where(Admin.email == admin_email))
    ).scalar_one_or_none()
    if existing_admin is None:
        db.add(
            Admin(
                email=admin_email,
                password_hash=hash_password(settings.ADMIN_PASSWORD),
            )
        )

    # 2. Company profiles
    existing_companies = {
        c.name for c in (await db.execute(select(CompanyProfile))).scalars().all()
    }
    for comp in SEED_COMPANIES:
        if comp["name"] not in existing_companies:
            db.add(CompanyProfile(**comp))

    # 3. Preset curricula
    existing_presets = {
        c.title
        for c in (
            await db.execute(select(Curriculum).where(Curriculum.is_preset.is_(True)))
        )
        .scalars()
        .all()
    }
    for curr in SEED_CURRICULA:
        if curr["title"] not in existing_presets:
            db.add(
                Curriculum(
                    title=curr["title"],
                    is_preset=True,
                    raw_source_text=curr["raw_source_text"],
                    parsed_topics_json=curr["parsed_topics_json"],
                )
            )

    await db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_initial_data(session)
    yield


settings = get_settings()

app = FastAPI(
    title="TechScreen Assess API",
    version="1.0.0",
    description="AI-powered technical assessment and corporate interview platform.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(admin.router)
app.include_router(candidate.router)
