# Sheets

A sheet is a spreadsheet kept in the workspace: tabs of cells holding numbers,
words and formulas, filled in by hand, by a model in the chat beside it, or by
an agent anywhere else. What a formula comes to is worked out on the server,
so the editor, the agents and an exported .xlsx all agree on every value.

Sheets live under **Design → Sheets**.

## The sheets list

The list shows every sheet in the workspace, the one worked on last first, with
how many tabs and filled cells each holds. **Search sheets** narrows it by name.
**+ New sheet** makes an empty one and opens it; a row's buttons rename it and
remove it after asking.

**Import** makes a sheet from a file - .xlsx, .xls, .ods or .csv - one sheet per
file, named after it. Every tab comes across with its values and formulas;
formatting - colours, fonts, borders, number formats - does not.

## The sheet editor

The editor is a grid, with a format bar and a formula bar above it and the tabs
below.

- **Click** a cell to select it, **Shift+click** or drag to select a block, and
  click a column letter or a row number to take the whole column or row.
- **Type** on a selected cell to write over it; **Enter**, **F2** or a
  double-click edits what is there. **Enter** puts it down and moves down,
  **Tab** moves right, **Escape** lets it go. The arrow keys move, with
  **Shift** held they stretch the selection, and **Delete** empties it.
- The **formula bar** shows what the selected cell holds as it was typed - the
  formula rather than its result - and can be typed in too.
- A cell starting with `=` is a **formula**: `=A1+A2`, `=SUM(B2:B13)`,
  `=AVERAGE(Costs!C2:C20)`, `=IF(D2>0,"up","down")`, with Excel's function
  names and commas between arguments. Most of Excel's functions are there; one
  that is not shows `#NAME?`. A formula that cannot be worked out shows its
  error - `#DIV/0!`, `#REF!`, `#NAME?` - in red.
- The **format bar** formats the selected cells: **bold**, *italic*,
  underlined and struck through (**Ctrl+B**, **Ctrl+I** and **Ctrl+U** too, which
  can be changed in Preferences), a text colour and a fill, left, centre or right
  alignment, wrapped text, and how a number is shown - General, Numeric,
  Percentage, Currency in $, €, £ or zł, or Date, with a place more or fewer
  after the point. A number format changes only how the number is shown: type
  `0.25` and format it as a percentage to see `25%`, and a formula reading it
  still reads 0.25. The eraser takes all of a cell's formatting away. An empty
  cell can be formatted, so a coloured header row stays coloured across its
  gaps, and **Delete** empties cells without taking their formatting.
- **Copy**, **cut** and **paste** work between sheets and with other
  spreadsheets. What you copy within Orknux is pasted as it was typed, formulas
  and formatting and all; what you paste from elsewhere comes in as its text,
  and the cells it lands on keep their formatting. A formula is pasted as
  written, without its addresses moved.
- **Drag** the corner of the selection to carry on: one number counts up from
  itself, two or more go on by their step, text ending in a number counts on,
  and a formula moves with the drag. Hold **Ctrl** to copy the numbers instead.
  The formatting is carried along with them.
- **Drag** the edge of a column's letter to make it wider or narrower;
  double-click the edge for the usual width again.
- The **tabs** along the bottom switch between the sheet's tabs. **+** adds one,
  a double-click renames one, and **×** on the open tab removes it after
  asking. Renaming a tab does not rewrite the formulas that name it.

### Tables

**Format as table** on the format bar makes the selection a table, as Excel's
does: its first row is the header, drawn bold in the table's colour, and the
rows under it are banded. With one cell selected it takes the filled block
round that cell. Pick one of five looks - blue, orange, grey, gold or green.
A cell's own formatting is drawn over the table's, and removing the table
leaves the cells and that formatting as they were.

With a cell of a table selected, the same button changes the table: its look,
banded rows on or off, filter buttons on or off, its name, or **Remove
table**. Typing in the row just under a table, or the column just right of it,
takes the table in that far.

The **▾** on each header cell sorts the table on that column - A to Z or Z to
A, numbers before text and empty cells last, each row moving whole with its
formulas and formatting - and filters it: untick a value and the rows holding
it are hidden, the row numbers showing the gap. A filter is kept with the sheet,
so it is still on when the sheet is opened again; **Show all** takes it off.

### Links

A cell holding nothing but a web or email address - `https://example.com`,
`www.example.com`, `mailto:someone@example.com` - is a link, drawn underlined
in the link colour. So is `=HYPERLINK("https://example.com/report","Report")`,
which shows its words and leads to its address, as in Excel; the address may
be worked out too, as in `=HYPERLINK("https://example.com/order/"&A2,A2)`.
Only web and email addresses are links.

A click selects a link's cell like any other; **Ctrl+click** (Cmd+click on a
Mac) opens it in a new tab, and hovering shows its address. **Insert link** on the
format bar, or **Ctrl+K** (changed in Preferences), asks for an address -
`example.com` will do - and the words to show; on a cell that already leads
somewhere it opens on that link, with **Remove link** to leave just the words.

### Freezing rows and columns

**Freeze** keeps rows at the top, columns at the left, or both in view while
the rest of the tab scrolls: the top row, the first column, or everything above
and left of the selected cell. A table made near the top offers to freeze its
header. **Unfreeze** lets them scroll again.

### Finding

**Ctrl+F** (Cmd+F on a Mac, and changed in Preferences with the documents'
Find) opens a find box over the grid. It finds cells by what they show - a
formula's result, a number as its format writes it - or by what was typed into
them, and says how many it found. **Enter** and **Shift+Enter** go to the next
and the one before, in reading order; **All tabs** looks in every tab. A match
in a row a filter hides is gone to all the same, and the box says so. **Escape**
closes it.

### Refresh

**Refresh** reads the sheet again from the server and draws it - for when an
agent is writing to it while you have it open. Anything you have not saved yet
is kept, merged into what came from the server.

**Undo** and **Redo** go back over every change, and the sheet saves itself a
moment after you stop typing, as every Design editor does. Somebody else with
the same sheet open is shown at the top, their pointer moves over the grid,
and what they save lands in yours cell by cell.

## Asking a model

The chat down the right works in the sheet: ask it to lay out a budget, add a
total under every column, or explain how the formulas fit together. It reads
the sheet as it is saved, writes cells and tabs, and each change it makes is one
step **Undo** goes back over. Files go into the chat as in every editor - a CSV
or a workbook dropped there is read as its text.

## Export

**Export** saves what is on the screen and downloads it, named after the sheet:

- **XLSX** - every tab, with its formulas and formatting, for Excel,
  LibreOffice or Google Sheets. A table goes out as a real Excel table, in the
  matching built-in style, with its banding, its filter buttons and its filter;
  a blank header is named Column1, Column2 in the file, as Excel requires. Frozen
  rows and columns go out as a frozen pane. A link goes out as one Excel
  follows, in its blue. An .xlsx brought in keeps its tables, its frozen pane
  and its links. An .xlsx or .xls brought in keeps its
  formatting as far as the format bar can show it; an .ods comes in without.
- **CSV** - the open tab, as its values.

## Agents and sheets

An agent with Orknux access, or a client connected over MCP, works in sheets
with these tools:

- `orknux_sheets` lists the sheets in the workspace.
- `orknux_sheet` reads one: each tab's cells as they were typed and what they
  come to, and where a link leads, a whole tab or one range of it.
- `orknux_create_sheet` makes a sheet, empty or with cells.
- `orknux_write_sheet_cells` writes cells in one tab - values, formulas and
  formatting, in one call - and answers what they came to. It also makes,
  changes and removes tables and freezes rows, as `orknux_create_sheet` can.
  `orknux_sheet` reports each tab's tables and frozen rows.
- `orknux_change_sheet_tabs` adds, renames and removes tabs, and sets column
  widths.

Each answers with the sheet's link, which opens it in the editor.
