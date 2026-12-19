# Loom’s first ten papers

Find ten people who build a real paper in Loom. Ask whether three of them still use it a week later. Those are targets for the first month, not a prediction. Start with Linux users in university maths, physics and CS groups who already have a folder of TeX files. They can try a copy between deadlines without migrating a project.

Use **Loom LaTeX editor** in video titles and profiles so people can distinguish it from the screen recorder. Lead with one promise per post. Try “Open a folder of LaTeX files, edit a sentence and see the PDF. No account needed.” Save optional agent demos for a separate audience.

## One afternoon of prep

1. Follow the [latest download](https://github.com/monabji/Loom/releases/latest) on a clean machine. Promote only installers you can verify. Choose **Try a sample paper**, make a change, check the PDF, then open a copy of a real project. Record any friction before inviting people.
2. Record one 20-second clip at readable zoom. Start on the PDF with a missing citation. At second 3 open Manuscript Studio with Ctrl+Shift+M. Show the reference problem, fix the key in the source and finish on the rebuilt PDF. Use a sample with a known bibliography entry. Caption each action. Leave the result on screen for three seconds. Cut the same recording into a short GIF for the README and a subtitled video for social feeds.
3. Prepare a tiny folder with that broken example and a one-line fix. Share the example alongside the video. Give a lab TA permission to reuse it in a LaTeX workshop. A useful exercise gives people a reason to pass Loom along even if they already have an editor.

## A month around classes

| When     | Work                                                                                                                                                                                                    | What to learn                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Days 1–3 | Ask five classmates individually for ten minutes. Watch them try the sample, then a project copy. Stay quiet until they get stuck.                                                                      | Where does the first build fail?                      |
| Days 4–7 | Fix the most common obstacle. Ask one lab or Linux club for a five-minute demo slot. Share the clip with the group if invited.                                                                          | Can someone else explain Loom in one sentence?        |
| Week 2   | Share the citation clip on Bluesky and LinkedIn on separate days. Check the current rules in r/LaTeX before sharing a technical walkthrough. If unclear, ask moderators first.                          | Which channel brings people who actually try a paper? |
| Week 3   | If this is the first public HN demo, submit the [runnable repo](https://github.com/monabji/Loom) to Show HN on a day you can answer questions. Write your own account of building it.                   | What stops an experienced TeX user from switching?    |
| Week 4   | Publish a short tutorial on a recurring problem, such as preparing an arXiv ZIP locally. Send the fix to people who asked for it. Ask returning users whether a labmate would find the exercise useful. | Which workflow warrants another demo?                 |

[Show HN](https://news.ycombinator.com/showhn.html) wants a project people can try and discourages routine version announcements and soliciting votes. [HN’s guidelines](https://news.ycombinator.com/newsguidelines.html) cover AI-generated text. Write submissions and replies yourself. [Reddit’s guidance](https://support.reddithelp.com/hc/en-us/articles/28012014962580-How-do-I-keep-spam-out-of-my-community) leaves promotion rules to individual communities. Avoid automated comments, mass DMs and recycled posts.

## Copy to adapt

**A classmate**

> Have you got ten minutes after class? I made a LaTeX editor and I’d love to watch someone try it without me explaining anything. I’ve got a sample paper, so you can leave your thesis out of this.

**Bluesky, with the clip**

> My least favourite character in a finished paper is [?]. I built Loom to help find the missing reference before I send the PDF. Here’s what that looks like on Linux. Try the sample paper → https://github.com/monabji/Loom

**LinkedIn, with a screen recording**

> I’m a college student in India building a LaTeX editor called Loom. I’d love to see what happens when someone opens a project I’ve never seen. If you write in LaTeX on Linux, try opening a copy of your folder. Did the right PDF build? I’d love to hear where it got stuck. https://github.com/monabji/Loom

**A playful follow-up**

> I gave my LaTeX editor’s website a bug on purpose. Try waking it up.

Attach a five-second beetle clip and the live website link. Keep this separate from the practical demo so you can tell which attracts writers.

## Automate the repetitive bits

- Spend 30 minutes on Sunday scheduling two posts per week. [Buffer Free](https://buffer.com/pricing) allows three channels and ten queued posts per channel. Keep replies manual. Turn one real support question into a recorded fix, a searchable tutorial and a short post. Get permission before quoting anyone.
- Save the following as a local script outside the repo. Run weekly with authenticated GitHub CLI access, or use a weekly user timer on your computer. The dated files can be refreshed on the same day. Keep them private. [GitHub traffic](https://docs.github.com/en/rest/metrics/traffic) covers a rolling 14 days, so use daily rows and avoid adding overlapping windows. [Release assets](https://docs.github.com/en/rest/releases/releases) have cumulative download counts. Compare snapshots for each filename.

```bash
#!/usr/bin/env bash
set -euo pipefail
folder="$HOME/loom-metrics/$(date -u +%F)"
mkdir -p "$folder"
gh api repos/monabji/Loom/traffic/views \
  --jq '.views[] | [.timestamp,.count,.uniques] | @tsv' > "$folder/views.tsv"
gh api --paginate repos/monabji/Loom/releases \
  --jq '.[] | select(.draft == false and .prerelease == false) | .tag_name as $tag | .assets[] | select(.name | test("AppImage$|exe$")) | [$tag,.name,.download_count] | @tsv' > "$folder/downloads.tsv"
```

Track post date, channel, hook, replies, confirmed first builds and voluntary seven-day check-ins in a private note. Downloads can include repeat attempts and automated checks. Ask people how they found Loom. Avoid collecting papers or private logs. If people watch but never try it, show installation and the sample in the next clip. If they try it once and leave, fix the most common blocker before spending more time on reach.
