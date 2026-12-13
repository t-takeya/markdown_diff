# Changelog

## 0.4.5

- Decide whether to reserve space for the scrollbar markers from the page without that space, so the padding and the markers no longer flicker when the page height is close to the window height.
- Check that the escaped form of raw HTML image tags appears in the preview, not only that the raw tag is absent.
- Update markdown-it to 15.0.3 to resolve two advisories (GHSA-vfgh-jcmw-g37q, GHSA-gfr2-rv44-r23c); crafted Markdown could make the preview take a very long time to render.

## 0.4.4

- Hide the scrollbar markers when the preview does not scroll, and reserve space for them when the scrollbar is an overlay so they no longer cover the right pane.
- Position the scrollbar markers from the document geometry instead of `offsetTop`.
- Add a regression test that raw HTML in Markdown stays escaped now that webview scripts are enabled.

## 0.4.3

- Mark the positions of added, removed, and changed blocks on the right pane's vertical scrollbar of the preview diff.
- Enable scripts in the preview webview (restricted by a nonce-based Content-Security-Policy) to draw the scrollbar markers.

## 0.4.2

- Retry an automatic Markdown preview that failed to load a Git revision when the diff tab is activated again, instead of keeping the text diff until it is reopened.
- Expand tests for explicit source diff commands, unchanged files, files outside Git or missing from HEAD, unsaved editor content, image source rewriting, and the openBeside setting.

## 0.4.1

- Restrict diff commands to local Markdown files and ignore unsupported explicit selections without falling back to the active editor.
- Remove Source Control menu buttons whose file-extension conditions used the active editor instead of the selected resource; keep automatic Markdown previews and editor commands.
- Keep standard Git diffs when either comparison file is not Markdown.

## 0.4.0

- Automatically replace Git Markdown diff tabs with rendered previews using the original comparison revisions and editor group.
- Add the renderSourceControlDiff setting to opt out of automatic previews.
- Preserve complete Markdown structures and reference links, and compare rendered blocks without hiding code whitespace changes.
- Support .markdown files, local preview images, and the openBeside setting for explicit preview commands.

## 0.3.1

- Updated the Japanese README link in README.md.

## 0.3.0

- Changed source and preview diff commands to compare Git HEAD content against the current working tree instead of comparing local formatted output.
- Updated Source Control commands to show Git file changes for selected Markdown resources.
- Updated command titles and documentation for Git source and rendered preview diff workflows.

## 0.2.2

- Fixed Markdown Format Diff: Show Formatted Preview Diff From Source Control so it is registered during extension activation.
- Kept contributed command titles concise to avoid duplicated category text in VS Code error messages and menus.

## 0.2.1

- Registered `Markdown Format Diff: Show Formatted Preview Diff From Source Control` at activation time so the Source Control command can run.
- Removed duplicated command category text from contributed command titles.
- Updated package metadata and lockfile for the 0.2.1 VSIX release.
- Kept package validation clean by preserving audit and install-script warning fixes.

## 0.2.0

- Added rendered Markdown preview diff for comparing current and formatted preview output side by side.
- Added `Markdown Format Diff: Show Formatted Preview Diff` to the Command Palette, editor context menu, and Git Source Control resource menu.
- Added Markdown Format Diff: Show Formatted Preview Diff From Source Control for rendered preview diffs from Git Source Control resources.
- Added `markdown-it` as a runtime dependency for preview rendering.

## 0.1.1

- Added Japanese README documentation.
- Added cross-links between the English and Japanese README files.
- Excluded development-only Git ignore metadata from the packaged VSIX.

## 0.1.0

- Initial Marketplace-ready release.
- Added Markdown formatted diff preview command.
- Added Source Control resource menu integration for Markdown files in Git repositories.
