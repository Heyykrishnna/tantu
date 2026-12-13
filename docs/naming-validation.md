# Naming refactor validation

Completed on 13 December 2026 against the existing local working tree. Application error codes now use lowercase snake case, application constants use lower camel case, long helpers have shorter descriptive names, and generic transaction/retry callbacks use `fn`. React component and hook naming rules, environment keys, HTTP methods, SQL syntax and provider/formula values retain their required casing.

Examples include `invalid_pagination`, `version_conflict`, `workspaceTx`, `runRecordRules`, `readLimit` and `pageRows`. In-repository callers, error comparisons, tests and documentation were updated together. The generated OpenAPI failure schema now requires lowercase codes; external API consumers must use the new lowercase values.

## Passed

- `npm run build`: frontend and backend production builds passed.
- `npm --prefix frontend run lint`, `npm --prefix frontend run typecheck` and `npm --prefix frontend test`: passed; 22 frontend tests passed, including lowercase server-error, connection-error and unreadable-response cases.
- `npm --prefix discovery run check`: lint, type checks and all 20 discovery unit tests passed.
- `npm --prefix backend run contracts:openapi` and `npm --prefix backend run contracts:check`: generated and verified the contract. All 215 JSON differences from the pre-task contract add the lowercase error-code pattern; no endpoint or payload changes were introduced.
- Focused backend tests for application errors, pagination and provider errors: all 50 passed.
- `npm --prefix discovery run test:l1a:browser -- --grep 'real task/page persistence|lost save acknowledgement|guest access|two browser editors|rich formatting'`: all five browser journeys passed.
- `git diff --check`: passed.
- Task-local AST comparison against the saved pre-task source verified the intended naming/casing changes and redundant-alias removal across all 108 modified application source files, with no additional logic changes. No unrelated files were deleted.

## Existing failures and incomplete checks

The pre-task source was saved before editing. Backend unit tests, integration tests and test type checks were also executed against that isolated copy with the same installed dependencies.

| Check | Current result | Pre-task comparison |
| --- | --- | --- |
| `npm test` | Tooling: 10 passed. Frontend: 22 passed. Backend: 627 passed, 33 failed, out of 660. The chained command stops before discovery. | All 33 backend failure names match the saved source. Three added backend tests pass. Discovery was run separately and passed. |
| `npm --prefix backend run test:integration` | 34 passed, 11 failed, out of 45, using isolated temporary PostgreSQL databases | The same 11 failures occur in the saved pre-task source. No new failure names. |
| Backend lint, reached through `npm run lint` | Fails on unused `_obs` in `backend/test/helpers/mock-app.ts:152` | Reproduced before any edits; this helper was preserved. Frontend and discovery lint pass separately. |
| `npm --prefix backend run typecheck` | Nine diagnostics in existing test fixtures | Diagnostics exactly match the saved source: incomplete `Property` fixtures and optional injection payload/header typing in the route validation tests. Production backend compilation passes. |
| Full `npm --prefix discovery run test:l1a:browser` | Four passed, one failed, one interrupted and six did not run when stopped | Search waits for a placeholder without `mail`, while both saved and current UI include `mail`. The run was stopped after an incorrect port-based diagnosis; it had actually started. The five targeted journeys above were then run to completion and passed. Full browser qualification remains incomplete. |
| `npm run architecture:check` | Fails on stale source fingerprints/citations | Already failed before this task because of the existing uncommitted system changes. The historical diagram baseline was not silently accepted or repinned. |

The existing backend functional-test failures involve telemetry and domain-route fixtures. Integration failures cover calendar/provider writes, invitation expiration, collections, projects and optional workspace queries. This refactor preserves their pre-task behavior; it does not claim those separate defects are repaired.

Prettier is not configured in this repository. Existing ESLint, type checks, production builds, contract checks and whitespace checks were used; no formatting dependencies, suppressions or styling changes were introduced.
