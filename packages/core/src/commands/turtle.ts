// SPDX-License-Identifier: Apache-2.0
import { type Command, command } from '../command';
import { LogoError } from '../errors';
import { formatValue, toNumber } from '../values';
import { listInput, numberInput } from './args';

/**
 * The milestone-1 turtle subset, kept so that the benchmark runs. The 2D
 * graphics phase replaces it with the full sections 6.1 to 6.5.
 */
export const turtleCommands: readonly Command[] = [
  command('turtle', 'forward', 1, (vm, a, n) => vm.host.forward(numberInput(a, 0, n))),
  command('turtle', 'back', 1, (vm, a, n) => vm.host.forward(-numberInput(a, 0, n))),
  command('turtle', 'right', 1, (vm, a, n) => vm.host.right(numberInput(a, 0, n))),
  command('turtle', 'left', 1, (vm, a, n) => vm.host.right(-numberInput(a, 0, n))),
  command('turtle', 'home', 0, (vm) => vm.host.home()),
  command('drawing', 'clearscreen', 0, (vm) => vm.host.clearScreen()),
  command('drawing', 'wash', 0, (vm) => vm.host.wash()),
  command('drawing', 'penup', 0, (vm) => vm.host.setPenDown(false)),
  command('drawing', 'pendown', 0, (vm) => vm.host.setPenDown(true)),
  command('drawing', 'showturtle', 0, (vm) => vm.host.setTurtleVisible(true)),
  command('drawing', 'hideturtle', 0, (vm) => vm.host.setTurtleVisible(false)),
  command('drawing', 'setpencolor', 1, (vm, a, n) => {
    const colour = listInput(a, 0, n);
    const [r, g, b] = colour.items;
    if (colour.items.length !== 3 || r === undefined || g === undefined || b === undefined) {
      throw new LogoError('error.wrongType', `${n}: ${formatValue(colour)}`);
    }
    vm.host.setPenColor(toNumber(r, n), toNumber(g, n), toNumber(b, n));
  }),
  command('drawing', 'animation', 0, (vm) => vm.host.setAnimation(true)),
  command('drawing', 'stopanimation', 0, (vm) => vm.host.setAnimation(false)),
  command('drawing', 'refresh', 0, (vm) => vm.host.repaint()),
];
