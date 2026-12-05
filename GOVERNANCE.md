# Governance

Loom is maintained by its contributors. This document explains who can make decisions and how the project handles disagreement.

## Roles

**Contributors** report bugs, review code, improve documentation and submit pull requests. Anyone can contribute under the [Code of Conduct](CODE_OF_CONDUCT.md).

**Maintainers** have write access, review contributions, apply labels, manage releases and enforce the Code of Conduct. The current maintainer list is the set of users with the repository admin or maintain role on GitHub.

**Release managers** are maintainers who prepare a release. Any maintainer can perform the steps in [docs/RELEASE.md](docs/RELEASE.md).

## Decisions

Routine changes use lazy consensus. A pull request with passing checks and no unresolved objection can be merged by a maintainer.

A larger change needs an issue with a written plan before implementation. Examples include a new process boundary, a new storage format, a provider protocol change or a user-visible change that alters saved data. Maintainers discuss the plan in the issue and record the decision there.

When maintainers disagree, the change stays open until someone proposes a concrete compromise or a maintainer calls a vote. A simple majority of maintainers decides. If the vote is tied, the change does not land. A maintainer who disagrees with a decision can ask for a later review, but should not revert the change without discussion.

## Becoming a maintainer

A contributor can be invited to become a maintainer after a sustained record of good changes, careful reviews and constructive issue work. There is no fixed count of contributions. Maintainers look for judgment about user data, security and scope, not only code volume.

A new maintainer starts with review and triage access. Write access follows after the existing maintainers agree.

## Releases

`staging` integrates contributions. `main` is the stable branch and the source of releases. Maintainers promote `staging` to `main` through a pull request, run the release checklist and push a version tag. Release assets are built by the release workflow, not uploaded from an unverified local build.

## Trademark

The Loom name and branding are governed by [TRADEMARK.md](TRADEMARK.md). Maintainers decide requests to use the marks beyond what that policy allows, including community packages and mirrors, and approve official builds that carry the Loom branding.

## Conflict of interest

A maintainer who has a financial or personal interest in a change should say so and let other maintainers decide. This applies to vendor relationships, sponsored work and competing products.

## Changes to this document

Open a pull request that explains the problem with the current process. A governance change needs approval from a majority of maintainers and stays open for at least seven days so contributors can comment.
