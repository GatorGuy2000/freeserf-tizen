# FreeSerf mobile v0.2.3 acceptance record

The project owner approved v0.2.3 on December 10, 2026 after physical iPhone
Safari testing. These results were reported by the owner.

| Result | Count |
|---|---:|
| Passed | 20 |
| Partial | 0 |
| Failed | 0 |
| Untested | 0 |
| Acceptance rate | 100% |

All 11 save manager corrective tests passed. All nine gameplay regressions
passed, covering map panning, tap accuracy, pinch-to-zoom, long press,
road construction, building construction, landscape layout, Expand, and
supplemental controls with independent menu magnification. No additional
defects were reported.

The accepted commit is `0aec9828a21238102db4f52357c0dfe16f4a984b`, tagged
[`v0.2.3`](https://github.com/GatorGuy2000/freeserf-tizen/releases/tag/v0.2.3)
from `mobile-touch-v0.2.3`. The associated
[PR #4](https://github.com/GatorGuy2000/freeserf-tizen/pull/4) was open and
mergeable with a clean merge state at review. GitHub listed no automated
checks or review decision on the PR. Hosting development branches directly
from the accepted commit. The gameplay feature freeze is in effect.

Extended advanced-mission testing, long-duration gameplay, physical tablet
compatibility, and independent offline operation remain future validation.

## FreeSerf mobile v0.3 acceptance record

On December 11, 2026, the project owner approved the hosted v0.3 build
after physical iPhone Safari testing. Results were **12/12 passed (100%)**,
with 0 partial, 0 failed and 0 untested. No further defects were reported.

The owner verified permanent HTTPS access, use without Windows, cellular
access away from home Wi-Fi, version identification, private SPAE.PA import,
original mission gameplay, map and touch controls, menu magnification,
save management, hosted save persistence, save migration, and landscape
and expanded gameplay.

- **Accepted source** [v0.3](https://github.com/GatorGuy2000/freeserf-tizen/tree/v0.3)
  at `06ef12af370fe4dc067fe861811c82335067f659`.
- **Production artifact** [7d71f42](https://github.com/GatorGuy2000/freeserf-tizen/tree/7d71f42b82bb271d67b92302689e8f8e1adf2865)
  at `7d71f42b82bb271d67b92302689e8f8e1adf2865` on `gh-pages`.
- **Production build** [GitHub Pages run 48703123753](https://github.com/GatorGuy2000/freeserf-tizen/actions/runs/48703123753).

The v0.4 branch starts from the accepted source. The gameplay freeze
continues. The production branch requires the owner's explicit promotion
approval after staged verification.

## FreeSerf mobile v0.4 acceptance record

On December 11, 2026, the owner completed the physical iPhone standalone
checklist with **15/15 passed (100%)**, 0 partial, 0 failed and 0 untested.
The checks covered Home Screen installation, icon, standalone launch, private
SPAE.PA import, safe areas, rotation and Expand, touch, menu scaling, keyboard
and Save, save migration and isolation, standalone persistence, background
and resume, screen lock, device restart, and browser compatibility. The
owner also confirmed Amazon Fire Silk browser gameplay. Silk installation
and offline operation remain unverified. No further defects were reported.

The exact accepted source is
[v0.4 at 3de530c](https://github.com/GatorGuy2000/freeserf-tizen/tree/v0.4).
[PR #5](https://github.com/GatorGuy2000/freeserf-tizen/pull/5) was mergeable
with no required checks reported. Its legacy GitHub native build jobs failed.
The production artifact was built directly from the accepted tag and published
at [fa5f5ac](https://github.com/GatorGuy2000/freeserf-tizen/tree/fa5f5ac100a42d54acf1ac979b1c316171244008).
The accepted v0.3 artifact remains at 7d71f42 in Pages history.
