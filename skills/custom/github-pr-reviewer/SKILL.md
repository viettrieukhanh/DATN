---
name: github-pr-reviewer
description: >-
  Guidelines for Conventional Commits, pre-commit code review, verification checks, and PR
  preparation. Use whenever reviewing code diffs, auditing changes before commit/merge,
  drafting commit messages, or preparing pull requests.
---

# GitHub Workflow & PR Guidelines

When helping the user review changes, commit code, or create PRs, adhere to:

1. **Commit Message Format**: Use Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, `test:`, `perf:`) with an optional scope:
   - Example: `feat(map): implement dynamic risk coloring based on rainfall`
2. **Pre-Commit Code Review Checklist**:
   - Check for hardcoded credentials/secrets (e.g., `ADMIN_SECRET_KEY`, `DB_PASSWORD`, `.env` secrets) and debug leftovers (`console.log`, temporary files).
   - Verify async API handlers and database calls have proper `try/catch`, HTTP status codes, and input validation.
   - Flag unintended edits outside the requested scope.
3. **Verification Before Commit**: Run the relevant project checks (such as `npm run lint`, `npm run build`, `npm test`) after final edits before declaring code ready to commit or merge.
4. **Branching & Repo Hygiene**: Check `git status` first (if the directory is not yet a git repository, report that clearly instead of running git commit flows). Avoid committing large features directly to `main`; suggest a feature branch (`git checkout -b feature/<name>`).