// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { session } from './harness';

/** The language parts of files (section 6.14) and the `.lgo` format (section 9.1). */

describe('directories', () => {
  it('starts in the home folder and changes directory', () => {
    const engine = session();
    engine.host.files.directories.add('/home/pupil/work');
    expect(engine.value('directory')).toBe('/home/pupil');
    engine.run('cd "work');
    expect(engine.value('dir')).toBe('/home/pupil/work');
    engine.run('cd "..');
    expect(engine.value('dir')).toBe('/home/pupil');
    engine.run('setdir "/home');
    expect(engine.value('dir')).toBe('/home');
  });

  it('requires an absolute path for setdirectory and a relative one for changedirectory', () => {
    expect(session().errorOf('setdir "home')).toBe('error.badPath');
    expect(session().errorOf('cd "/home')).toBe('error.badPath');
    expect(session().errorOf('cd "missing')).toBe('error.fileNotFound');
  });

  it('prints the contents of the current directory', () => {
    const engine = session();
    engine.host.files.directories.add('/home/pupil/work');
    engine.host.files.files.set('/home/pupil/a.lgo', '');
    expect(engine.run('files').host.lines).toEqual(['a.lgo work/']);
  });
});

describe('.lgo files', () => {
  it('saves procedures, adding the extension, and loads them back', () => {
    const engine = session();
    engine.run('to square :n\nrepeat 4 [fd :n rt 90]\nend\nto twice :x [:y 2]\noutput :x * :y\nend');
    engine.run('save "shapes [square]');
    expect(engine.host.files.files.get('/home/pupil/shapes.lgo')).toBe('to square :n\nrepeat 4 [fd :n rt 90]\nend\n');
    engine.run('saved "all.lgo');
    const saved = engine.host.files.files.get('/home/pupil/all.lgo')!;
    expect(saved).toBe('to square :n\nrepeat 4 [fd :n rt 90]\nend\n\nto twice :x [:y 2]\noutput :x * :y\nend\n');

    const other = session();
    other.host.files.files.set('/home/pupil/all.lgo', saved);
    other.run('load "all');
    expect(other.value('(twice 3 4)')).toBe('12');
    expect(other.value('procedures')).toBe('[ square twice ]');
  });

  it('writes and reads the main-command line', () => {
    const engine = session();
    engine.vm.mainCommand = 'square 50';
    engine.run('to square :n\nend\nsaved "main');
    expect(engine.host.files.files.get('/home/pupil/main.lgo')!.split('\n')[0]).toBe('# Main Command: square 50');
    const other = session();
    other.host.files.files.set('/home/pupil/main.lgo', engine.host.files.files.get('/home/pupil/main.lgo')!);
    other.run('load "main.lgo');
    expect(other.vm.mainCommand).toBe('square 50');
  });

  it('requires relative paths', () => {
    expect(session().errorOf('save "/tmp/x []')).toBe('error.badPath');
    expect(session().errorOf('load "/tmp/x')).toBe('error.badPath');
    expect(session().errorOf('load "missing')).toBe('error.fileNotFound');
  });
});

describe('flows', () => {
  it('replaces the file with the lines written, on close', () => {
    const engine = session();
    engine.host.files.files.set('/home/pupil/out.txt', 'old\n');
    engine.run('openflow 1 "out.txt writelineflow 1 [a] writelineflow 1 [b]');
    expect(engine.host.files.files.get('/home/pupil/out.txt')).toBe('old\n');
    engine.run('closeflow 1');
    expect(engine.host.files.files.get('/home/pupil/out.txt')).toBe('a \nb \n');
  });

  it('appends lines at the end, on close', () => {
    const engine = session();
    engine.host.files.files.set('/home/pupil/log.txt', 'x \n');
    engine.run('openflow 2 "log.txt appendlineflow 2 [y z] closeflow 2');
    expect(engine.host.files.files.get('/home/pupil/log.txt')).toBe('x \ny z \n');
  });

  it('reads lines as lists and characters as codes', () => {
    const engine = session();
    engine.host.files.files.set('/home/pupil/in.txt', 'hello [big] world\r\nAB');
    engine.run('openflow 1 "in.txt');
    expect(engine.value('readlineflow 1')).toBe('[ hello [ big ] world ]');
    expect(engine.value('endflow? 1')).toBe('false');
    expect(engine.value('readcharflow 1')).toBe('65');
    expect(engine.value('readcharflow 1')).toBe('66');
    expect(engine.value('endflow? 1')).toBe('true');
    expect(engine.value('listflow')).toBe('[ [ 1 /home/pupil/in.txt ] ]');
    engine.run('closeflow 1');
    expect(engine.value('listflow')).toBe('[ ]');
  });

  it('reports an unknown flow', () => {
    expect(session().errorOf('closeflow 9')).toBe('error.fileAccess');
  });
});

describe('without a file host', () => {
  it('reports the file commands as not available', () => {
    const engine = session();
    Object.defineProperty(engine.host, 'files', { value: undefined });
    expect(engine.errorOf('print directory')).toBe('error.notAvailable');
  });
});

describe('images', () => {
  it('draws a loaded image at the turtle', () => {
    const engine = session();
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]);
    engine.host.files.images.set('/home/pupil/dots.png', { image: { width: 2, height: 1, data }, format: 'png' });
    engine.run('pu setpos [100 100] loadimage "dots.png');
    expect(engine.host.pixelAt(100, 100)).toEqual([255, 0, 0]);
    expect(engine.host.pixelAt(101, 100)).toEqual([0, 0, 255]);
    expect(engine.errorOf('loadimage "missing.png')).toBe('error.fileNotFound');
    expect(engine.errorOf('loadimage "/tmp/x.png')).toBe('error.badPath');
  });

  it('saves the drawing or a part of it, PNG unless the extension says JPEG', () => {
    const engine = session();
    engine.run('setpc red fd 50 saveimage "all [] saveimage "part.jpg [-10 0 10 60]');
    const all = engine.host.files.images.get('/home/pupil/all.png')!;
    expect(all.format).toBe('png');
    expect([all.image.width, all.image.height]).toEqual([1000, 1000]);
    const part = engine.host.files.images.get('/home/pupil/part.jpg')!;
    expect(part.format).toBe('jpeg');
    expect([part.image.width, part.image.height]).toEqual([20, 60]);
    expect(engine.errorOf('saveimage "x [1 2 3]')).toBe('error.wrongType');
  });
});
