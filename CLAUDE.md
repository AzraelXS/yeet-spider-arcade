# Yeet Spider Arcade

Low-poly physics minigames starring a robot spider, made with and for a 7-year-old.

## The one rule: edit sources, then build

`index.html`, `feeder.html`, `golf.html` and `lab.html` are **built output**. Do not edit them.
The code lives in `engine/` (shared by every game) and `games/<name>/` (one folder per page).

```
python3 build.py            # after any change to engine/ or games/
python3 build.py --check    # before committing: fails if a built page is stale
```

Commit the sources and the rebuilt `.html` files together. See `ENGINE.md` for the layout and APIs.

## Testing

There is no node here; the browser is the test runner. Every page exposes the engine as the global `YS`,
so physics and drawing can be exercised headlessly from the page's console (build a `YS.World`, a
`YS.Spider`, step it, inspect positions; call `YS.spiderParts` with a stub `g = { M: new Proxy({}, { get: (_, k) => k }) }`
to get draw matrices). Seed `Math.random` for repeatable runs. Some preview browsers have no WebGL: the
games then stop after the engine loads, but `YS` is still there.
