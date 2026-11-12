---
id: repeat
part: start
order: 2
title: Repeating
---

## Saying it once

The square in the last lesson needed the same two orders four times. {{prim:control.repeat}} does that for you. It takes a number and a list of orders in square brackets:

```logo
repeat 4 [forward 100 right 90]
```

The turtle runs what is inside the brackets 4 times.

## Other shapes

A triangle has 3 sides. To come back to where it started, the turtle must turn 360 degrees in all, so each turn is 360 divided by 3:

```logo
repeat 3 [forward 120 right 120]
```

The same idea works for any number of sides. Try 5, 6, 8 or 36:

```logo
repeat 6 [forward 80 right 60]
```

With many short sides, the shape looks like a circle:

```logo
repeat 36 [forward 15 right 10]
```

## A star

If the turtle turns further than it needs to, the lines cross and make a star:

```logo
repeat 5 [forward 150 right 144]
```

## Repeating a repeat

You can put a {{prim:control.repeat}} inside another one. This draws 12 squares, turning a little after each:

```logo
repeat 12 [repeat 4 [forward 80 right 90] right 30]
```

**Tip:** {{prim:control.repcount}} tells you which time round the turtle is on: 1, then 2, then 3, and so on.

```logo
repeat 20 [forward repcount * 5 right 90]
```
