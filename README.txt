ATLAS GEO MAPPING MARKUP EDITOR
================================

HOW TO START
  Double-click "Atlas Geo Mapping Markup Editor.html".
  It opens in your web browser. Use Google Chrome or Microsoft Edge.
  An internet connection is needed (the 3D part loads from the web).

WORKFLOW
  1. Open image      - opens the screenshot at its original size.
     or Paste        - copied a picture or took a screenshot (Win+Shift+S)?
                       Press Ctrl+V or click Paste. It opens the same way.
                       The Box tool is ready to use.
  2. Mark it up      - Box tool (B): drag to draw a box.
                       Number stamp (N): each click places the next number.
                       Edit marks (V): click a box or number to move,
                       resize, renumber or delete it.
                         - white corner: resize (opposite corner stays put)
                         - blue side dot: move just that side
                         - Alt + corner: move one corner on its own
                         - green dot: rotate the box (Shift = 15 deg steps),
                           or use the rotate buttons in the right panel
                         - small bar beside the selected box:
                           Copy (placed beside it), rotate 15/90, Delete
  3. Border (top)    - drag the Border bar to add white space evenly on all
                       4 sides. Let go and it stays. Ctrl+Z undoes it.
  4. Save PNG        - saves  <name>-marked.png
                       or  canvas-<name>.png  when a border was added

SAVE FOLDER
  Click "Folders" at the top to choose where pictures are saved.
  The choice is remembered. Chrome may ask once per visit for
  permission - click Allow. Without a folder, pictures go to
  Downloads. Existing files are never overwritten.

QUICK SIZES
  Boxes:   10, 14, 16 px      Numbers: 20, 30, 40, 50 px
  Click the pencil button next to them to change the sizes.
  Keys 1 2 3 4 pick a quick size (for the tool, or for the selected marks).

DETECT BUILDING (house button, key D)
  Click on a roof - a box is drawn around that building, turned to
  match it. Sloped roofs (sides in different shades) are joined into
  one box. Missed a side? Shift+click it to add it to the box.
  Fix small errors with Edit marks (or hold Ctrl).
  Ctrl+Z removes a wrong box.
  How far it spreads   box stops short? move right. spills onto the
                       ground? move left.
  Cut thin spills      stops the box following a road or fence
  Gap from roof edge   space between roof and box line
  Works best when the roof colour stands out from the ground. Trees
  or shadows over a roof, or joined buildings with the same roof,
  may need a quick fix by hand.
  FIND ALL ROOFS (Shift+D, or the button in the Detect panel)
    Boxes every roof it can find in one go, then you clean up:
    hold Ctrl + click a wrong box, Del deletes it, X splits a box
    that holds 2 houses, J merges pieces, Ctrl+Z undoes the search.
    How picky   1 = find more roofs (more wrong boxes too) - the default
                5 = fewer mistakes (may skip some roofs)
    Smallest / Biggest roof (px): 0 = picked from the picture size.
    Trees, grass, shadows and long strips (roads) are skipped.

BOX STYLE (learned from your team's markups)
  Boxes: red, thin (4 px), angled to match the building.
  Detect and Find all draw boxes only. Add numbers yourself with
    the Number tool (N).

MERGE AND SPLIT BOXES (Edit marks)
  Merge (J)   select 2 or more boxes (drag a selection box or
              Shift+click), then press J or click Merge.
              They become one box around all of them.
  Split (X)   press X (or click Split), then drag a line right
              across the box where it should be cut. A cut that is
              nearly square to the box sides is made exactly square,
              so you get two boxes. Hold Shift for a straight line.
              Esc cancels. Works on joined houses boxed together.
  Ctrl+Z undoes either one.

TABS
  Work on several pictures at once - each tab keeps its own marks,
  undo history and zoom.
  New (or the + at the end of the tabs) opens an empty tab.
  Opening or pasting a picture while the current tab has work in it
  opens it in a new tab. Click x (or middle-click) to close a tab.

SELECTING MANY MARKS (Edit marks tool)
  Drag a box over empty space   select every mark it touches
  Shift + click                 add / remove one mark
  Ctrl+A                        select all marks
  Then: Delete removes them all, drag moves them together,
  Copy duplicates them, arrow keys nudge them.

SHORTCUT KEYS
  Click "Shortcuts" (top right) or press ? to see every key.
  To change one: click Change and press the new key (Ctrl/Alt/Shift
  combos work). If that key was used by something else, it moves.
  Reset all puts the original keys back. Saved on this computer.

  Original keys:
    V  Edit marks      B  Box            G  Angled box     N  Number
    T  Text            A  Arrow          L  Line           C  Circle
    D  Detect building   Shift+D  Find all roofs
    J  Merge selected boxes   X  Split a box
    S  Stickers        K  Marker         P  Pencil         E  Eraser
    F  Fill            I  Eyedropper
    1-4  quick sizes   [ ]  smaller / bigger
    R / Shift+R        rotate selected 15 deg right / left
    Delete             delete selected     Ctrl+D  copy selected
    Ctrl+A             select all marks
    Ctrl+Z / Ctrl+Y    undo / redo
    Ctrl+S             Save PNG            Ctrl+Shift+S  Save project
    Ctrl+O             Open image
    Alt+N  new tab     Alt+W  close tab    Alt+[ / Alt+]  previous / next tab
    +  -  0            zoom in / out / fit

  Always the same (cannot be changed):
    hold Ctrl          use Edit marks from any tool (let go to go back)
    Ctrl+V             paste a copied picture or screenshot
    Ctrl + mouse wheel zoom (touchpad pinch works too)
    Space + drag       move around when zoomed in
    Arrow keys         nudge the selected marks (Shift = 10 px)
    Esc                deselect / cancel
