# SFinder Tools User Guide

This guide explains the tools available from the **SFinder** menu in QniaPC.
`PC Solver` solves **one concrete visible queue**, while the other pages expose SFinder-style analysis features through the web interface.

The SFinder analysis pages support 2 through 6 target lines. The separate PC Solver currently provides 4L, 5L, and 6L modes.

---

## Common inputs

### Field / Fumen
You can draw the field directly or paste a Fumen code or Fumen URL.
`Lines` is the target height that must be filled to complete the PC. The SFinder analysis pages support **2 through 6 lines**.

- `2-4L Mode`: 2, 3, or 4 lines
- `5-6L Mode`: 5 or 6 lines
- These two mode groups belong to the analysis pages. PC Solver instead provides separate 4L, 5L, and 6L buttons.
- Blocks above the selected target height are not allowed.
- Chance / Saves / Minimals / Per-save minimals analyze the first Fumen page, including its placed piece.
- For these four tools, the number of empty cells up to `Lines` must be a positive multiple of four, and each queue needs at least one piece per four empty cells.

### Queue
SFinder-style queue patterns are supported.

```text
TOILJSZ        one exact queue
*p7            every permutation of seven pieces
*!             alias of *p7; every permutation of seven pieces
[TILJS]!       every permutation of the listed pieces
T,*p7          fixed T followed by a seven-piece bag
*!{O>T}        seven-piece bag restricted to queues where O appears before T
I[JS]![TO]!,*p2
A;B            analyze both branches
```

Branches separated by a semicolon (`;`) are kept as separate analysis cases.
Bag expressions can be followed by an order condition in braces. In `*!{O>T}`, the piece on the left must appear before the piece on the right. Separate multiple conditions with a comma or `&`, for example `*!{O>T,L>S}`.

### Hold
When `Use hold` is enabled, the calculation includes normal Hold usage.
Keeping it enabled is recommended unless you intentionally want a no-Hold calculation.

### Advanced options
Open `Advanced` in Minimals or Per-save minimals to choose Size solver and Quality. Closing the panel preserves your selection.

- `Size solver: Auto` (default) starts with Rust and hands the same problem to CP-SAT when the proof looks long. If CP-SAT is unsupported by the browser, HiGHS takes over instead.
- `Size solver: Rust / CP-SAT / HiGHS` explicitly selects the solver that proves the minimum number of solutions. Kernel simplification may already prove the minimum without calling it. `Rust` never hands off, so hard problems can take much longer.
- CP-SAT (from Google OR-Tools) uses two solver workers and requires JSPI, SharedArrayBuffer and cross-origin isolation. Forcing CP-SAT in an unsupported environment reports an error. Auto only falls back for missing capabilities; loading or calculation errors are reported.
- Quality rates how easy the selected solutions are to place. A solution is harder if even its easiest placement order leaves more empty cells covered from above, or splits more pieces across an already cleared row. Soft drops, tucks and spins do not count against it.
- `Quality: Bounded` keeps the minimum number of solutions exact, while quality optimization uses a matrix-dependent bounded budget. Different size solvers can select different equally small sets.
- `Quality: Optimal` proves the quality optimum. When several sets share that optimum, any one of them may be returned. It has no time limit and can take more than 15 minutes on very large patterns. Changing an input or leaving the page cancels the calculation.

CP-SAT and HiGHS are downloaded only when needed. CP-SAT releases its dedicated Worker and threads after each proof. QniaPC also recycles its solver Worker after HiGHS use.

---

# PC Solver

> **Finds actual PC solutions for the current field and one concrete queue.**
> Unlike the SFinder pattern tools, this is intended for directly solving the specific queue visible during Tetris PC play.

### Inputs
- Field or Fumen
- Target line count: 4, 5, or 6 in the current PC Solver UI
- A **concrete queue** containing only `TILJOSZ`
- Display mode: `One` or `All`

The number of pieces required for the PC is:

```text
pieces needed = (Target lines × 10 - occupied cells) / 4
```

### One minimal
If the queue length is exactly the number of pieces required, `One minimal` returns **one preferred solution**.

The solver prefers the solution that is easiest to place: fewer empty cells covered along the way and fewer pieces split across an already cleared row. Equally easy solutions are ranked by the number of playable piece orders. Remaining ties are resolved deterministically so the same input produces the same preferred solution.

Despite the UI label, this is not a minimum-cover calculation. It selects one preferred solution for the concrete queue.

### All
Under the same exact-queue condition, `All` returns **every distinct PC solution**.

### Save mode
If the queue contains **at least one extra piece**, the solver uses the first `pieces needed + 1` pieces as a save calculation.

- `One`: shows a preferred solution for each piece that can be saved
- `All`: shows every solution grouped under Save T / I / L / J / O / S / Z
- Pieces after the required `P+1` prefix are ignored

PC Solver does not accept SFinder pattern syntax such as `*p7` or `[TILJS]!`.

---

# Chance

> **Calculates how often the field can be Perfect Cleared across a queue pattern.**
> Use it when you want the PC success rate and the exact queues that fail.

### Inputs
- Field or Fumen
- Queue
- Lines
- Use hold

### Results
- `Chance`: PC success percentage
- `Success`: number of successful queues
- `Total`: total expanded queues
- `Failed`: number of failed queues
- List of failed queues

For example, `*p7` checks all 5040 permutations of seven pieces.

Chance is the best choice when you only need **whether a PC is possible**. If you also need representative solution Fumens, use Minimals instead.

---

# Saves

> **Measures which exact pieces or piece combinations can remain after a PC.**

### Inputs
- Field or Fumen
- Queue
- Lines
- Optional: `Saves`
- Use hold

Leave `Saves` empty, or enter `ALL`, to list every distinct exact save outcome. Each row shows its success rate and successful queue count. Exact multiplicity is preserved, so `T` and `TT` are different outcomes.

Enter comma-separated expressions to calculate several wanted-save conditions in one run. Results stay in input order.

```text
T,I,TT
^T,!T,S&&Z
TT#T>X
/O{0,1}/,TT
```

`expression#label` assigns a display label without changing the calculation. Commas inside a regular expression are preserved. Each wanted-save result shows its own success rate, success/total count, failure count, and a collapsible failed-queue list when failures exist.

---

# Minimals

> **Finds the smallest set of solutions needed to cover the queue pattern.**
> Use it when you want a small collection of representative PC solutions instead of one solution for every queue.

### Inputs
- Field or Fumen
- Queue
- Lines
- Optional: `Saves`
- Use hold
- Size solver: Auto / Rust / CP-SAT / HiGHS
- Quality: Bounded / Optimal

Leave `Saves` empty to find minimals across all PC solutions.

> In the current web UI, use an **empty Saves field** for all solutions. Do not type `all`.

To restrict the result to a save condition, enter one of the following expression forms in `Saves`. Parentheses can be combined with `||`, `&&`, and `!`.

```text
T
T || I
TI
!O
```

Save conditions require a bag-aware SFinder pattern such as `*p7`, `[....]!`, or `...pN` so the final-bag pieces can be identified.

### Results
- Number of queues satisfying the PC/save condition
- Number of minimal solutions
- Coverage count for each selected solution
- Result Fumen

Selected solutions are displayed in **coverage-descending order**. If two solutions cover the same number of cases, their deterministic solution key is used as the tie-break.

For example, if three selected solutions cover 300, 200, and 120 queues respectively, they are displayed in that order.

### How to interpret it
Minimals is not simply "pick the solutions with the highest individual coverage."
It first finds a **globally smallest solution set that covers all successful cases**, then sorts the selected solutions by coverage for easier viewing.

The number of selected solutions is exact in both Quality modes. `Bounded` and `Optimal` only change how QniaPC chooses between sets that have that same minimum size. Minimals defaults to `Quality: Bounded`.

As with Saves, use a pattern that provides final-bag information when applying a save condition.

---

# Per-save minimals

> **Finds representative/minimal solutions separately for every possible saved piece.**
> Use it when you want one section for Save T, another for Save I, and so on.

### Inputs
- Field or Fumen
- `Queue`
- Lines
- Optional: Result title
- Use hold
- Size solver: Auto / Rust / CP-SAT / HiGHS
- Quality: Bounded / Optimal

If the current field needs `P` pieces to complete the PC, every input queue must contain exactly **P+1 pieces**.

```text
pieces needed = (Lines × 10 - occupied cells) / 4
queue length = pieces needed + 1
```

For example, on a 5-line field with 26 occupied cells:

```text
remaining cells = 50 - 26 = 24
pieces needed = 6
queue length = 7
```

### One exact queue
For one concrete queue, the tool quickly selects the easiest solution to place for each save piece that is possible.

### Pattern input
For a queue-pattern matrix, the tool computes an **exact minimal covering set for each saved piece**.

Per-save minimals defaults to `Quality: Optimal`. Small matrices may use the engine's internal exact shortcut; this is intentional.

### Results
For Save T / I / L / J / O / S / Z, the page shows:

- Whether that save is possible and its rate
- Number of minimal solutions
- Solution Fumens

When a save group contains multiple solutions, higher-coverage solutions are displayed first. The current UI does not list each solution's numeric coverage count separately.
