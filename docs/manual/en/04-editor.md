---
id: editor
part: start
order: 4
title: The editor and the Play button
---

## Opening the editor

The **editor** is where you write procedures. Open it with the EDITOR button at the top right, with Alt+E, or by typing {{prim:workspace.editall}} on the command line. To open it on just one procedure, use {{prim:workspace.edit}}:

```logo
edit "square
```

If that procedure does not exist yet, the editor starts an empty one for you to fill in.

## Saving or not

- **{{ui:editor.save}}** (Alt+Q) defines every procedure in the text. If one of them has a mistake, nothing changes: the editor stays open and tells you what is wrong.
- **{{ui:editor.discard}}** (Alt+C) forgets your changes.
- The **X** button asks first if you have changed something.

## Finding and replacing

The magnifier button opens a search bar at the top of the editor. Type a word to find it; open the second field to replace it. Undo and redo are there too, and you can print your procedures with the printer button.

## The main command

At the bottom of the editor there is a field called **{{ui:editor.mainCommand}}**. Write one line of Logo there, often the name of your best procedure with its inputs:

```logo
square 100
```

After you save, the **{{ui:toolbar.play}}** button in the toolbar runs that line. When you save your program to a file, the main command goes with it, so whoever opens the file can press Play straight away.

## Colours in your program

The editor colours what you type: commands in one colour, your own procedures in another, numbers, words and variables in others, and comments in grey. A **comment** starts with `#` and is for people, not for the turtle:

```logo
# A big square
square 200
```

You can change these colours, or turn them off, in Preferences.
