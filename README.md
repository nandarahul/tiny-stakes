# Tiny Stakes

*Little baby. Big predictions.*

A private baby shower pool. Guests choose $5, $10 (default), $20 or $50. Existing entries retain their $10 stake. Guests pick Boy or Girl, then pay the host directly. The site records payments and calculates payouts. It never moves money.

## Try it locally

Use Node 24 or 26. No dependencies or build step.

```sh
npm test
npm start
```

Open http://localhost:5173 for guests and http://localhost:5173/host.html for the host. Copy the generated host key from the terminal. Unless you set HOST_KEY, the key changes each time the server starts. The pool persists in market.sqlite. Old browser-only bets are not imported.

For a free local event, use a trusted private Wi-Fi network that allows devices to reach each other. On a Mac, run `ipconfig getifaddr en0` to check the Wi-Fi address. Open http://YOUR-LAN-IP:5173 on a second phone before sharing it. Keep the laptop awake and use localhost for host controls. Local HTTP is unencrypted. Use HTTPS hosting on shared or untrusted networks.

## Deploy from GitHub to Render

For automated setup, choose New → Blueprint in Render and connect the GitHub repo containing render.yaml. Review the paid Starter service and 1 GB disk before approving. Retrieve HOST_KEY from the service environment and follow step 5 below. For manual setup, follow all steps.

GitHub Pages only serves static files. Push the project to a GitHub repository, keeping .gitignore in place. Do not commit a database or credentials.

1. In [Render](https://render.com/docs/web-services), create a Node Web Service connected to that repository. Choose a paid instance with one replica.
2. Set the build command to `node --version` and start command to `npm start`.
3. Set NODE_VERSION to `24`, DB_PATH to `/var/data/market.sqlite`, and HOST_KEY to a private random value generated with `openssl rand -hex 24`.
4. Attach a [persistent disk](https://render.com/docs/disks) at `/var/data` before accepting bets. Without it a restart or deploy can lose the pool.
5. Deploy, visit the HTTPS service URL with /host.html appended, and unlock with HOST_KEY. Share only the root URL. Test a dummy entry and restart the service to verify persistence. Use New pool before the party.

## At the reveal

- Check the venue's rules, local requirements and hosting terms before using real money. Keep the link private. Anyone with it can submit pending picks and view display names, sides, stakes and results. Only the authenticated host sees payment status. Guests have no verified identity. Use distinct names and verify each payment in person.
- Mark paid only after checking the pick and receiving the listed amount. Only pending entries can be removed. Guest projections assume all picks are funded. The paid split and payouts use confirmed entries only. Other phones refresh every 2.5 seconds.
- Close betting before the reveal. Confirm or remove all pending picks. Announce the winner with the reveal button and pay the displayed amounts offline. Reopening clears the result, so avoid it after paying anyone.
- The split and chart use dollars wagered. Each payout is the pot times the winning stake divided by all stakes on the winning side. Extra pennies go to the largest fractional remainders, breaking ties by submission order. If nobody picked the winner, refund everyone. New pool archives the previous round in SQLite and clears it from the interface.
