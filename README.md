# Group rows and total them

> Part of a set of small tools for spreadsheet files: https://mr-noor-aldeen.github.io/csv-tools/

The pivot table people build by hand: a column of regions and a column of amounts, and they want one row per region with a total. Doing it by hand in a spreadsheet means dragging, and the total quietly skips the cells Excel decided were text.

https://mr-noor-aldeen.github.io/groupby/

## What it does

- Group by one column, or several at once (region and month, customer and product).
- Count the rows in each group.
- Sum, average, smallest, largest, or count of different values, from the column you pick.
- `Sales` and `sales` are one group unless you turn that off.
- An empty group value shows as `(blank)` rather than disappearing.
- Order the result by first appearance, by group name, or by the total.

## The numbers it reads

`1,240.50`, `1.240,50`, `(500)` as -500, `500-` as -500, `$1 240,50`, `EUR 12`. It reads the separator convention from the cell itself: when a cell has both `.` and `,`, the one that comes last is the decimal.

What it refuses to read: text, blanks (left out of the total, not counted as zero), and percentages. `12%` is not added to a column of amounts, because a sum of mixed percentages and money is a wrong number dressed as a right one. Every cell it could not read is counted and named above the result, per column, so the total is never quietly short.

## What it does not do

It does not build a cross-tab with groups across the top and down the side. It gives one row per group, which is what a CSV can be trusted to hold. If you need the two-way layout, group on two columns and it comes out as a long table you can pivot anywhere.

## Runs offline

One page, two scripts, no dependencies, no network calls. Open `index.html` from disk and it works.

## Checks

```
node test.js
```

Twenty-six checks: the number reader (thousands separators, European decimals, parentheses, trailing minus, currency, percentages refused, text refused), grouping on one and two columns, count, sum with blanks skipped, average over readable cells only, min and max, distinct values with case folding, blank group labels, unreadable cells reported, a blank total when nothing was readable, float rounding, group order, CSV quoting in and out, semicolon files, sorting by number and by name, and Arabic-Indic digits.
