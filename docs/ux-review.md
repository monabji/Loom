# Loom usability review

All six findings have been addressed in the desktop workspace. The original findings came from a workflow review. First-time authors have yet to evaluate the changes.

| Workflow          | What changed                                                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conflicting files | “Your edits” and “Changes from outside Loom” show the two versions side by side. Changed lines are highlighted. Each button says which copy it replaces. When a comparison exceeds the diff limit, both copies remain readable without highlights. |
| Project errors    | Failed folder opens offer another folder. Failed saves retry the affected file. File loading, creation and refresh have their own recovery actions. Errors without a safe retry show guidance without a save shortcut.                             |
| Agent repairs     | “Draft a fix request” preserves existing draft text, adds the current build guidance and focuses the composer. “Review and send” reminds the author that sending is still required.                                                                |
| PDF controls      | The toolbar and preview use “Create PDF” before the first successful build and “Update PDF” afterward. The build button stays disabled during compilation. Stop is a separate action.                                                              |
| Setup problems    | Missing tools, folder problems and main-document choices lead to their respective setup actions. Only source problems offer a repair draft.                                                                                                        |
| Manual writing    | An agent finishing a request leaves a hidden PDF hidden. “View change in PDF” appears on the review card for pending passage edits when a matching PDF is ready.                                                                                   |

## Suggested usability session

Ask a first-time author to open a multi-file paper, repair a broken reference, recover an external edit and export the latest PDF. Check whether they can identify which version is saved, whether a request has been sent and how to recover from each error.
