# Taash

Card games to play online with friends: Callbreak now, with Hearts, Teen Patti and Rummy to follow.
Play at **https://sheshant.github.io/cards**.

Sign in with Google, create a table, and share the 6-digit code with three friends. There are no
computer players: every seat is a real person. Play chips and points only, never real money.

## How it fits together

- `engine/`: the rules of each game as plain TypeScript, tested with `npm test`.
- `server/`: a Cloudflare Worker with one Durable Object per table. It shuffles, deals, checks
  every move and sends each player only their own cards.
- `app/`: the website (Next.js, exported as static files for GitHub Pages).

## Running it locally

```sh
npm install && (cd server && npm install)
npm run server        # game server on 127.0.0.1:8787
npm run dev           # website on localhost:3000/cards
npm test              # rules tests
npm run test:server   # plays whole games against the local server
```

With `NEXT_PUBLIC_DEV_AUTH=1` in `.env.local` (and `DEV_AUTH=1` in `server/.dev.vars`), open
`localhost:3000/cards/?as=Priya&quick=1` to play as test players without Google sign-in. Neither
setting exists in the live site or server.

## Credits

Card designs: [Vector Playing Cards](https://github.com/notpeter/Vector-Playing-Cards) by Byron Knoll,
public domain. Music and sounds are synthesised in the browser.
