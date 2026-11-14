---
id: conditions
part: start
order: 7
title: Choosing and repeating with conditions
---

## If

{{prim:control.if}} runs a list of orders only when something is true:

```logo
make "number random 10
if :number > 5 [print [big]]
```

With a second list, it runs that one when the condition is false:

```logo
if :number > 5 [print [big]] [print [small]]
```

You can compare with `=`, `<` and `>`.

## A procedure that calls itself

A procedure can use itself. Each time, it draws a little and calls itself again with a different input. It must stop at some point: {{prim:control.stop}} ends the procedure.

```logo
to spiral :length
  if :length > 200 [stop]
  forward :length right 91
  spiral :length + 3
end
```

```logo
spiral 5
```

## A tree

The same idea draws a tree: each branch carries two smaller branches.

```logo
to tree :length
  if :length < 8 [stop]
  forward :length
  left 30 tree :length * 0.7
  right 60 tree :length * 0.7
  left 30 back :length
end
```

```logo
clearscreen penup back 150 pendown
tree 80
```

## Stopping a program

If a program runs too long, or for ever, press the red **{{ui:button.stop}}** button. The program stops at once, and you can change it.
