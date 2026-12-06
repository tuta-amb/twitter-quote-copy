# twitter-quote-copy

Userscript for X/Twitter that adds a quote-copy button to every post's action bar (left of the Grok button).

Clicking it copies the post as a blockquote with an author name and linked handle under each post. On a permalink page (`/user/status/id`) it nests the thread above it, oldest ancestor deepest, then adds the selected post's permalink in `<small>` tags:

```
> > parent post
> > ― Parent Name [<plain>@parent</plain>](https://twitter.com/parent)
>
> selected post
> ― Display Name [<plain>@user</plain>](https://twitter.com/user)

<small>https://twitter.com/user/status/123...</small>
```

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) or Tampermonkey.
2. Open the raw script: <https://raw.githubusercontent.com/tuta-amb/twitter-quote-copy/main/twitter-quote-copy.user.js> — the manager will offer to install it. Updates come from this URL automatically.

## Slop disclaimer

This repo is AI-generated slop, written commit-by-commit by an AI assistant at the account owner's request. Output was checked against a fake DOM (jsdom) only; it has not been tested on the live Twitter site. It works as far as that goes, but read the code before you trust it. It's short.
