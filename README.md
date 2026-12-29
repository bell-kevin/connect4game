<a name="readme-top"></a>

# Connect 4

Play it here: <https://bell-kevin.github.io/connect4game/>

<p>
  <img src="screenshots/phone-dark.png" alt="A game on a phone in dark mode. The player whose turn it is has their whole card lit up." width="250">
  <img src="screenshots/phone-online.png" alt="An online game. It's your turn, and a green dot shows that Sam, on another phone, is here." width="250">
  <img src="screenshots/phone-win.png" alt="A win on a phone in light mode. The four discs are ringed and the board stays in view." width="250">
  <img src="screenshots/phone-past-games.png" alt="The list of past games, each with a small picture of how it ended." width="250">
</p>

A simple but fun Connect 4 game for two people. Put one phone on the table and take turns dropping discs, or play over the Internet, each on your own phone or computer. It's free, with no ads, no sign-in and no tracking.

## What's in it

- **Two players, one phone:** the board is ready as soon as the page opens. The card of whoever's turn it is lights up in their color, so everyone at the table can see it.
- **Two phones or computers, anywhere:** tap **Online**, send the link, and the other person's tap on it opens straight into the game. Nobody needs an account (see [Playing online](#playing-online)).
- **Take aim:** tap a column, or hold and slide to see where your disc will land. Two quick taps never drop two discs.
- **Discs that fall like discs:** they speed up, bounce and click into place. When a new game starts, the old ones drop out of the bottom.
- **Names and a running score:** whoever went second starts the next game.
- **Undo and redo**, even after a win.
- **Past games:** every finished game is kept on your device, and you can step through it disc by disc.
- **Someone to play when you're alone:** a computer player with four levels, from Easy (good for kids) to Expert, plus a hint button.
- **Works offline**, picks up where you left off, and can be added to your home screen.
- **Easy to see and use:** a star on every red disc and a ring on every yellow one, so color is never the only clue. It works with a keyboard, a screen reader, large text, less motion, and in light or dark mode.

## How to play

Take turns dropping a disc into one of the seven columns. It falls to the lowest open spot. The first player with four in a row wins: across, up and down, or on a diagonal. If the board fills up first, it's a draw.

On a keyboard, `1` to `7` drop a disc, or use the arrow keys and `Enter`. `U` is undo, `R` redo, `N` a new game and `?` the rules.

## Playing online

1. Tap **Online** (against the computer it's under **New game**), then **Start a game and get a link**, and send the link to the other person. They can also type the game's code.
2. The game starts when they open it. You're red and go first, and after that you take turns going first.
3. Under the board you can see whether the other person is there. If a phone is locked, loses its signal or closes the page, the game waits, and both boards catch up when it's back.

Good to know:

- **Both phones keep the whole game.** You can even drop your disc while the other person is away, and they get it when they're back.
- **Undo asks first.** The other person can say yes or no to you taking back your last disc.
- **After closing the page,** open the game again on the same phone. Within half an hour it goes straight back in, and for a week **Online** offers to go back.
- **Changing phones:** open the link on the other phone. If the first one isn't in the game any more, tap **Play here**. This works for the person who joined, not for the one who started the game.
- **Not sure a network will work?** **Online** has a check for that.

### How it works, and what the free services see

There's no server behind this game. It uses free public services that need no account:

| Service | What it does | What it sees |
| --- | --- | --- |
| [PeerJS](https://peerjs.com/)'s public server | Introduces the two devices to each other | Your internet address, the game's code, and that two devices are connecting |
| Google's and Cloudflare's address servers (STUN) | Tell each device its own public address | Your internet address |
| Four public [Nostr](https://nostr.com/) relays | The backup, when the two can't connect directly | Your internet address, and encrypted messages |

- **Directly, when that's possible:** once introduced, the two devices talk straight to each other over WebRTC, the same technology video calls use. The names and moves are encrypted, and the other player's device learns your internet address, as in a video call.
- **The backup:** some networks don't allow that, and mobile data often doesn't. After a few seconds without a direct connection, the messages go through the relays, encrypted with a key made from the game's code. They're marked as messages that relays hand on but don't keep.
- **No promises:** other people run these services for free. Any of them can be slow or down. The game keeps trying, and a running game that's connected directly doesn't need them. Playing on one phone and against the computer never do.
- Anyone who has the link can join while the other seat is empty, so send it only to the person you want to play.

## How the computer plays

It looks ahead through the moves both sides could make, in a separate thread so the board stays smooth.

| Level | How it plays |
| --- | --- |
| Easy | Takes a win when it sees one, but often misses your threats. |
| Medium | Always blocks a line of three, and looks three discs ahead. |
| Hard | Looks nine discs ahead. |
| Expert | Looks as far as it can in a second: a dozen discs or more early on, and to the very end once the board fills up. |

## Run it yourself

You need Node.js 22.18 or newer.

```bash
npm ci                # install exactly what package-lock.json lists
npm run dev           # start it on your computer, with live reload
npm test              # test the rules, the computer player, saving and online play
npm run build         # check the types and build the site into dist/
npm run test:browser  # play whole games in real browsers (after a build)
```

The browser tests need their browsers once: `npx playwright install chromium webkit`.

The rules are in [`src/engine/rules.ts`](src/engine/rules.ts) and the computer player is in [`src/engine/ai.ts`](src/engine/ai.ts). Neither needs a browser, so they're easy to reuse.

Online play is in [`src/online`](src/online). [`room.ts`](src/online/room.ts) is the game both phones keep a copy of, [`session.ts`](src/online/session.ts) keeps the two copies the same, [`line.ts`](src/online/line.ts) is the direct connection and [`mailbox.ts`](src/online/mailbox.ts) the backup. The tests use stand-ins for the free services.

Every pull request runs all the tests, and every push to `main` publishes the site to GitHub Pages.

Built with React, TypeScript and Vite. Online play adds [PeerJS](https://github.com/peers/peerjs) and [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1), which only load when you play online.

## License

Copyright (C) 2025-2026 Kevin Bell.

This program is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Connect 4 is a trademark of Hasbro. This is an independent project, not made or endorsed by Hasbro.

--------------------------------------------------------------------------------------------------------------------------
== We're Using GitHub Under Protest ==

This project is currently hosted on GitHub.  This is not ideal; GitHub is a
proprietary, trade-secret system that is not Free and Open Source Software
(FOSS).  We are deeply concerned about using a proprietary system like GitHub
to develop our FOSS project. I have a [website](https://bell-kevin.github.io/) where the
project contributors are actively discussing how we can move away from GitHub
in the long term.  We urge you to read about the [Give up GitHub](https://GiveUpGitHub.org) campaign 
from [the Software Freedom Conservancy](https://sfconservancy.org) to understand some of the reasons why GitHub is not 
a good place to host FOSS projects.

If you are a contributor who personally has already quit using GitHub, please
email me at **bellKevin@pm.me** for how to send us contributions without
using GitHub directly.

Any use of this project's code by GitHub Copilot, past or present, is done
without our permission.  We do not consent to GitHub's use of this project's
code in Copilot.

![Logo of the GiveUpGitHub campaign](https://sfconservancy.org/img/GiveUpGitHub.png)

<p align="right">(<a href="#readme-top">back to top</a>)</p>
