# Architecture
- Use shared page-shaped skeletons for route downloads and initial data or session loading; keep loaded content and active forms visible during background updates and submissions.
- Run live database access regression checks with SECURITY_DB_TESTS=1; opt-in keeps ordinary frontend tests independent of backend credentials.