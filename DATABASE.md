# Database Schema & Retention Specification

This document defines the persistence schema and data-minimization rules for Phase 5 (`SnapshotStore`, `TimelineStore`, and async webhook job state). Both local SQLite and production PostgreSQL targets share identical logical tables.

## Core Tables

### 1. `intelligence_reports`
Stores `IntelligenceReport` snapshots produced by `runIntelligenceScan()`.
- `report_id` (`TEXT PRIMARY KEY`)
- `subject_type` (`TEXT NOT NULL`: `account | pull_request | repository | commit`)
- `subject_key` (`TEXT NOT NULL`: e.g. `username` or `owner/repo#number`)
- `classification` (`TEXT NOT NULL`)
- `agent_attribution` (`INTEGER NOT NULL`)
- `behavioral_risk` (`INTEGER NOT NULL`)
- `pr_risk` (`INTEGER NOT NULL`)
- `code_risk` (`INTEGER NOT NULL`)
- `confidence` (`REAL NOT NULL`)
- `payload_json` (`TEXT NOT NULL`)
- `generated_at` (`TEXT NOT NULL`)
- **Indexes:** `(subject_key, generated_at DESC)` for contributor shift baselines.

### 2. `repo_shift_timelines`
Stores daily `RepoShiftTimelinePoint` rollups per repository.
- `repository` (`TEXT NOT NULL`)
- `day_utc` (`TEXT NOT NULL`, `YYYY-MM-DD`)
- `total_prs`, `organic_count`, `mixed_count`, `automation_count` (`INTEGER NOT NULL`)
- `automation_share` (`REAL NOT NULL`)
- `shift_spike` (`INTEGER NOT NULL`)
- **Primary Key:** `(repository, day_utc)`

### 3. `webhook_jobs`
Tracks asynchronous webhook scan jobs, retries, and two-level idempotency keys.
- `delivery_id` (`TEXT PRIMARY KEY`)
- `composite_key` (`TEXT NOT NULL UNIQUE`)
- `status` (`TEXT NOT NULL`: `queued | running | completed | dead_letter`)
- `attempts` (`INTEGER NOT NULL DEFAULT 0`)
- `updated_at` (`TEXT NOT NULL`)

## Data Minimization & Retention

- **Raw Event Snapshots:** Purged automatically after `RETENTION_DAYS` (default `30` days) by the scheduled retention job.
- **Aggregated Rollups:** `repo_shift_timelines` contains only anonymized daily counts and shares, retained for long-term drift baselines.
