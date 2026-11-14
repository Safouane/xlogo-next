---
id: first-steps
part: start
order: 1
title: First steps with the turtle
---

## Meet the turtle

In the middle of the drawing there is a small triangle. That is the **turtle**. It points up, and it has a pen. When it moves, it draws a line.

You give the turtle orders by typing them on the **command line**, the long field under the history, and pressing Enter.

## Moving forward

Type this and press Enter:

```logo
forward 100
```

The turtle moves forward 100 steps and draws a line. {{prim:turtle.forward}} needs a number: how far to go. Try a bigger number, then a smaller one.

To go the other way, use {{prim:turtle.back}}:

```logo
back 50
```

## Turning

{{prim:turtle.right}} turns the turtle to the right, by a number of degrees. A quarter turn is 90 degrees.

```logo
right 90
forward 100
```

{{prim:turtle.left}} turns to the left. Turning does not draw anything: the turtle only changes direction.

## Drawing a square

A square has four sides and four quarter turns. You can put several orders on one line:

```logo
forward 100 right 90 forward 100 right 90 forward 100 right 90 forward 100 right 90
```

## Starting again

{{prim:drawing.clearscreen}} wipes the drawing and puts the turtle back in the middle, pointing up.

```logo
clearscreen
```

**Tip:** most commands also have a short name, such as {{short:turtle.forward}} for {{prim:turtle.forward}}. The [{{ui:manual.reference}}](#reference) lists them all.

## If something goes wrong

If you make a mistake, a message in red appears in the history. Read it: it tells you which word the turtle did not understand. Click a line of the history to put it back on the command line, fix it, and press Enter again.
