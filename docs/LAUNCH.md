# Launch steps

Only the owner can do these steps, because they need your accounts. Do them in this order. After step 2
the public sample run works, so you have a valid live URL before you add any key.

Week 2 closes on **Sunday 27 December 2026, 23:59 PT**. This is Monday 28 December, 07:59 UTC and 13:29 in
India.

Run all commands in the project folder. Steps 1 to 5 were not tested by the agent that wrote them,
because they need a login. The commands come from the Convex, WorkOS and Sentry documents.

## 1. Convex login

```
npx convex login
npx convex dev --once
```

The first command opens a browser. The second one asks where the project belongs. Choose a new project with
the name `apex-control`, in the cloud.

## 2. First deploy

```
npm run deploy
```

The command builds the page, deploys the functions and prints the address `https://NAME.convex.site`. Open it
on a phone, press **Watch the sample run**, and approve the diff at the end.

## 3. WorkOS sign-in

1. Make an account at <https://dashboard.workos.com>. Copy the **Client ID**. This app does not need the API key.
2. In **Applications**, open your app and the **Redirects** tab. Set:
   - Redirect URI: `https://NAME.convex.site/callback`
   - Initiate login URI: `https://NAME.convex.site/login`
   - Sign-out URI: `https://NAME.convex.site`
3. In **Authentication**, open **Configure CORS** and add `https://NAME.convex.site`.
4. Give the client ID to the server:

   ```
   npx convex env set WORKOS_CLIENT_ID client_… --prod
   ```

5. Make the file `.env.production.local` with this line. Git ignores the file.

   ```
   VITE_WORKOS_CLIENT_ID=client_…
   ```

6. Deploy again with `npm run deploy`. Then sign in on the site.

If the page says that the server does not accept your sign-in, the two client IDs are different, or you did not
deploy after step 4.

## 4. Sentry

1. Make two projects at <https://sentry.io>: one for **React** and one for **Node.js**.
2. Add the DSN of the React project to `.env.production.local`:

   ```
   VITE_SENTRY_DSN=https://…
   ```

3. Give the DSN of the Node.js project to the server:

   ```
   npx convex env set SENTRY_DSN https://… --prod
   ```

4. Deploy with `npm run deploy`. Then send one test error and look for it in Sentry:

   ```
   npx convex run --prod sentry:report '{"where":"launch","type":"Test","message":"launch check"}'
   ```

   In Windows PowerShell 5.1, write each `"` inside the JSON as `\"`. The answer must be `"sent"`.

## 5. Public GitHub repository

Look at the files one time before this step. After it, they are public.

```
gh repo create apex-control --public --source . --push
```

Then:

1. Add `VITE_REPO_URL=https://github.com/YOUR_NAME/apex-control` to `.env.production.local`.
2. In `hackathon.md`, fill in **Live app**, **Repo**, **Frontend** (`Convex static hosting`) and
   **Convex deployment**. Add one log entry for the deploy.
3. Commit, push, and run `npm run deploy` again.

## 6. Replace the sample with a real run

This is the best improvement that you can make before you submit.

```
cd bridge
python apex_bridge.py run --team YOUR_MODULE:YOUR_FUNCTION --record run.jsonl
cd ..
node scripts/import-recording.mjs bridge/run.jsonl --title "What the run did"
npm test
npm run deploy
```

Read `convex/data/recording.json` before the deploy, because it becomes public. The page then says
"Recorded run". With only a saved `state.json`, give that file to the script. The page then says that the
state of each worker was not recorded.

## 7. Submit

1. Read the terms at <https://buildbreak.sh/terms>. The page did not load for the agent that made this app.
2. Sign in at <https://buildbreak.sh/submit>.
3. Give the live URL, the repository, and the partners **WorkOS** and **Sentry**.
4. You can edit the entry until the week closes. You can enter the same app again in a later week.

Description for the form:

> A live remote control for AI agents that run on your own computer. Start a goal from your phone, watch each
> worker as a tower in a night skyline, read the diff, and approve exactly that diff by its hash. The code stays
> at home; Convex carries the state. Try the sample run without an account, on two screens at once.

## Demo video, 75 seconds

Film the phone and the laptop in one picture. Use the real bridge, not the sample.

| Time | Picture | Words |
|---|---|---|
| 0:00 | Laptop at home, phone in the hand, away from the desk | "My AI agents run on this laptop. Until now I had to sit in front of it." |
| 0:08 | Phone: type a goal, press Start | "I send a goal from my phone. The page cannot send a path or a command, only a goal for a folder that I offered." |
| 0:18 | Towers light up on the phone and on a second screen | "Each tower is a worker. Every screen changes at once, because it is one Convex query." |
| 0:32 | A worker checks, then the final check passes | "The workers use private copies. A test command decides if the result is good." |
| 0:42 | Scroll the diff, show the number, press Approve | "I read the diff and approve exactly this one. If it changes, the laptop refuses." |
| 0:54 | Laptop: the file changes, `git diff` | "The laptop checks the hash and applies it." |
| 1:02 | Close the bridge, phone shows "offline" | "If the laptop goes away, a scheduled function tells every screen." |
| 1:10 | Landing page with the address | "Try the sample run on two screens. No account." |

## Draft post

Check each name in the app before you post. These accounts are linked from the sites of the partners.

X:

> My AI agents run on my own laptop. Now I can run them from my phone.
>
> Apex Control: start a goal, watch each worker live, approve the exact diff. The code stays at home.
>
> Built for Build Break with @convex, @WorkOS and @sentry.
>
> Try it, no account: LIVE_URL

LinkedIn, with the tags Convex, WorkOS and Sentry:

> My AI agents run on my own laptop, and they need a person at the end. That person had to sit at the desk.
>
> For Build Break I made Apex Control. I start a goal from my phone, watch each worker live, read the diff and
> approve it. The approval names the hash of the diff that I read, and the laptop refuses anything else. The
> models and the code stay at home.
>
> Convex does the live state, WorkOS the sign-in, Sentry the error reports.
>
> The sample run needs no account. Open it on two screens: LIVE_URL
> Code: REPO_URL
