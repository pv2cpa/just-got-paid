# Just got paid: notes for Claude

A finished app for a phone: “I just got paid. Where should this money go?” Plain HTML, CSS and JavaScript modules. Nothing to install or build, no server, no keys.

## Deploy it to GitHub Pages with `gh`

The files are served as they are from the root of `main`. Don’t add a framework, a bundler or an Actions workflow.

**First make sure the person knows this and is fine with it:**

- The repository will be public. On a free GitHub account, Pages only works from a public repository. With GitHub Pro it can be private, but the page itself is public either way.
- Nobody will see their money. The numbers in `example.js` are made up, and what they type stays in their own browser: it never reaches the repository or anyone else who opens the page.

Start every command below with `cd` into this folder. A folder change can get lost between two commands, and what gets published is the folder you’re in. They’re written for bash or zsh.

**1. Make the commit:**

```bash
gh auth status        # not signed in: gh auth login. Two accounts: ask which one, then gh auth switch --user NAME
npm test              # Node 20 or newer; go on without it if Node isn’t installed
git init -b main
git config user.name "$(gh api user --jq .login)"        # these two count for this folder only
git config user.email "$(gh api user --jq .id)+$(gh api user --jq .login)@users.noreply.github.com"
test -f paper.css && git add -A        # only in the right folder
git commit -m "Just got paid: where each paycheck should go"
```

**2. Look at it before it’s public:**

```bash
git log -1 --format="%an, %ae, %ce"; git ls-files | wc -l; git ls-files
```

- Both addresses end in `@users.noreply.github.com`. A public repository shows the address of every commit, and this one isn’t private.
- It’s this app and nothing else: 36 files.

If either is wrong, stop and put it right first.

**3. Put it on GitHub and turn Pages on:**

```bash
test -f paper.css && gh repo create just-got-paid --public --source=. --remote=origin --push --description "I just got paid. Where should this money go?"
echo '{"build_type":"legacy","source":{"branch":"main","path":"/"}}' | gh api -X POST "repos/{owner}/{repo}/pages" --input -
```

`{owner}/{repo}` stays as it is: `gh` fills it in.

**4. Wait for the first build, then look at it the way a visitor would.** Run this as one command:

```bash
for i in $(seq 20); do s=$(gh api "repos/{owner}/{repo}/pages/builds/latest" --jq .status 2>/dev/null); case "$s" in built|errored) break;; esac; sleep 5; done; echo "build: $s"        # still building? Run it again
url=$(gh api "repos/{owner}/{repo}/pages" --jq .html_url); echo "$url"
for f in "" index.html style.css paper.css app.js screens.js forms.js ui.js engine.js store.js example.js manifest.webmanifest icon-180.png; do curl -s -o /dev/null -w "%{http_code} $f\n" "$url$f"; done        # all 200
gh repo edit --homepage "$url"
```

**If something is in the way:**

- They already have a repository called `just-got-paid`: ask what they want. Don’t overwrite or delete it. Another name works just as well, because every path in the app is relative.
- The commit can’t be signed (`No secret key`): don’t put their private address back. `git commit --no-gpg-sign` with the same message makes it without a signature.
- The repository was made, but the push failed (an ssh key, for example): don’t create it again. `git remote set-url origin "https://github.com/$(gh api user --jq .login)/just-got-paid.git"`, then `gh auth setup-git`, then `git push -u origin main`, and go on with the Pages call.
- A later `git push` asks for a password: `gh auth setup-git`, then push again.
- The Pages call answers 409: Pages is already on. Go on with the next step.
- `build: errored`: `gh api -X POST "repos/{owner}/{repo}/pages/builds"` asks for a new build. If that one fails too, the last run on the repository’s Actions tab says why.
- 404 right after it says "built": it can take a few more minutes the first time.

**When it’s live, tell them:**

1. The link.
2. On an iPhone or iPad: open it in Safari and tap Share (if they don’t see it, it’s in the menu next to the address), then Add to Home Screen. Open it from there *before* typing any numbers. What is typed in Safari doesn’t move to the Home Screen copy, and Safari can delete it when nobody opens the page for a week.
3. The numbers live only on the device they were typed on, and on an iPhone only in that one icon. There’s no sync and no backup: if they delete the icon, add a second one or clear the browser’s data, they start from zero.

## Change it later

Commit and push to `main`; Pages builds again by itself. GitHub may serve the old files for up to ten minutes. Never put the person’s real numbers in the repository: it’s public.

| File | What it is |
|---|---|
| `engine.js` | All the money math: checks, bills, loans, trips. No page, no storage. |
| `forms.js` | Every sheet: what it shows, checks and saves. |
| `screens.js` | The four tabs, as HTML text. |
| `app.js` | Puts them together: taps, sheets, Undo, drawing. |
| `store.js` | Saves the plan in this browser (`localStorage`), safe with two tabs open. |
| `ui.js`, `example.js` | Small helpers; the made-up plan. |
| `style.css`, `paper.css` | The look; the paper patterns. |
| `RULES.md` | Every rule of the plan, with an example worked out. |

- Money is whole cents. Dates are local calendar days without a time.
- A state is never changed in place, because results are remembered per state object. Make a new object.
- Everything a person typed goes through `esc()` before it reaches the page.
- Changing the math? Change `RULES.md` with it, and run `npm test` before you push.
- The plan is in `localStorage` under `just-got-paid`, and a “Your numbers” sheet that was only half filled in under `just-got-paid-screen`. All Pages sites of one account share one address, so their other pages could read it: a reason not to host someone else’s scripts there.
- To try it here: `python3 -m http.server 8000`, then http://localhost:8000. Opening `index.html` as a file doesn’t work.
