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
