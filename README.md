# Mafia Night

The party game Mafia, with everyone playing on their own phone. One person hosts and gets a 4-letter code, and everyone else joins with that code. The app deals secret roles (mafia, spy, villagers) and runs each round:

1. **Night:** the mafia pick a victim, then the spy checks one player.
2. **Morning:** everyone sees who was killed, then talks it over on a timer.
3. **Vote:** everyone votes someone out.

The village wins when every mafia member is out. The mafia wins when there are as many mafia left as everyone else.

There's also a backup mode where one phone gets passed around, for when there's no signal.

## What's in this folder

| File | What it does |
|---|---|
| `server.js` | The game server. It needs no extra packages, only Node.js 18 or newer. |
| `package.json` | Tells the hosting service how to start the server. |
| `public/index.html` | The page everyone sees on their phone. |
| `public/manifest.webmanifest` and the `icon` files | Let people add the game to their home screen like an app. |

## Putting it online for free with Render

You need two free accounts: one at github.com, which stores the code, and one at render.com, which runs the game.

### 1. Put the files on GitHub
1. Sign up at **github.com**.
2. Click the **+** in the top right, then **New repository**.
3. Name it `mafia-night`, leave it **Public**, and click **Create repository**.
4. On the next page, click the link **uploading an existing file**.
5. Unzip `mafia-night.zip` on your computer. Open the folder and drag **everything inside it** onto the GitHub page, including the `public` folder.
   - Use Chrome or Edge for this step, because those browsers can upload folders.
   - Make sure `server.js` and `package.json` end up at the top level, not inside another folder.
6. Click **Commit changes**.

### 2. Run it on Render
1. Sign up at **render.com** and choose **Sign in with GitHub**.
2. Click **+ New**, then **Web Service**, then pick your `mafia-night` repository. If Render asks for permission to see your repositories, allow it.
3. Fill in these settings:
   - **Language / Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Click **Deploy Web Service**. After a minute or two it says **Live**, and you get a link like `https://mafia-night-xxxx.onrender.com`.

That link is your game. Open it on your phone, tap **Host a new game**, then tap **Invite friends**.

### Good to know about the free plan
- **It sleeps after about 15 minutes with nobody playing.** The first person to open it after that waits up to a minute while it wakes up. Open the link a minute before game night starts.
- **Restarts end the game in progress.** If Render restarts the server (rare while people are playing), everyone goes back to the start screen. Just host a new game.

## Changing things later
Edit a file on GitHub by clicking it and then the pencil icon. Click **Commit changes** and Render will update the live site automatically within a couple of minutes.

## Running it on your own computer (optional)
Install Node.js from nodejs.org. Then, in this folder, run:

```
npm start
```

Open http://localhost:3000. Other phones can join only if they're on the same Wi-Fi and use your computer's local address.
