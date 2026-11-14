---
id: variables
part: start
order: 6
title: Numbers, words and variables
---

## Printing in the history

{{prim:ui.print}} shows a value in the history:

```logo
print 3 + 4
print [Logo is fun]
```

The turtle can do arithmetic with `+`, `-`, `*` for times and `/` for divided by.

## Variables

A **variable** is a name for a value. {{prim:workspace.make}} gives it a value; a colon in front of the name gives it back:

```logo
make "size 80
print :size
repeat 4 [forward :size right 90]
```

The quote mark before `size` says "the word `size` itself", not something to run.

## Changing a variable

A variable can change while a program runs. This spiral grows a little each time round:

```logo
make "length 5
repeat 40 [forward :length right 90 make "length :length + 5]
```

## Random numbers

{{prim:math.random}} gives a different number each time: a whole number from 0 up to, but not including, the number you give.

```logo
repeat 20 [forward random 50 right random 360]
```

## Asking a question

{{prim:ui.read}} opens a box where you can type an answer. It keeps the answer in a variable:

```logo
read [What is your name?] "name
print sentence [Hello] :name
```
