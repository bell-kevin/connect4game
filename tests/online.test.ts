import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CODE_ALPHABET, FIRST_TABLE, KEEP_ROOM_MS, codeInLink, compare, dropIn, isCode, joinLink, newCode, newRoom, normalizeCode,
  readMessage, readRoom, readTable, scoreOf, starterOf, stateOf,
} from '../src/online/room.ts';
import type { Message, Room, Table } from '../src/online/room.ts';
import { DEAD_MS, QUIET_MS, Session } from '../src/online/session.ts';
import type { Link } from '../src/online/session.ts';
import { keysFor, lock, unlock } from '../src/online/mailbox.ts';
import { cols, dice } from './helpers.ts';

/** Two phones with a line between them that the tests can cut, slow down and restore. */
class World {
  now = 1_000_000;
  /** Messages on their way, oldest first. */
  post: { deliver: () => void; wire: Wire }[] = [];
  ends: { host: string[]; guest: string[] } = { host: [], guest: [] };
  host: Session;
  guest: Session;
  wires: Wire[] = [];

  constructor() {
    this.host = this.session(newRoom('ABCD2345', 1, 'Kevin', this.now), 'host');
    this.guest = this.session(newRoom('ABCD2345', 2, 'Robin', this.now), 'guest');
  }

  session(room: Room, who: 'host' | 'guest'): Session {
    return new Session(room, { now: () => this.now, changed: () => {}, ended: (why, name) => this.ends[who].push(name ? `${why} ${name}` : why) });
  }

  connect(guest = this.guest, host = this.host): Wire {
    const wire = new Wire(this, host, guest);
    this.wires.push(wire);
    host.open(wire.atHost);
    guest.open(wire.atGuest);
    this.settle();
    return wire;
  }

  settle(): void {
    for (let i = 0; this.post.length > 0; i++) {
      assert.ok(i < 500, 'the two phones never stop talking');
      const { deliver, wire } = this.post.shift()!;
      if (wire.up) deliver();
    }
  }

  pass(ms: number, ...awake: Session[]): void {
    const all = awake.length > 0 ? awake : [this.host, this.guest];
    for (let t = 0; t < ms; t += 1000) {
      this.now += 1000;
      all.forEach((s) => s.tick());
      this.settle();
    }
  }

  same(): void {
    assert.deepEqual(this.host.room.table, this.guest.room.table);
  }
}

class Wire {
  up = true;
  atHost: Link;
  atGuest: Link;
  constructor(world: World, host: Session, guest: Session) {
    const send = (to: () => void) => { if (this.up) world.post.push({ deliver: to, wire: this }); };
    const copy = (m: Message) => JSON.parse(JSON.stringify(m)) as unknown;
    const close = () => {
      if (!this.up) return;
      this.up = false;
      host.drop(this.atHost);
      guest.drop(this.atGuest);
    };
    this.atHost = { send: (m) => { const c = copy(m); send(() => guest.receive(this.atGuest, c)); }, close };
    this.atGuest = { send: (m) => { const c = copy(m); send(() => host.receive(this.atHost, c)); }, close };
  }
  /** The connection dies without either phone being told. */
  cut(): void { this.up = false; }
}

/** Plays '4455' with each player dropping their own discs. */
function play(w: World, text: string): void {
  for (const col of cols(text)) {
    const mover = stateOf(w.host.room.table).toMove === 1 ? w.host : w.guest;
    assert.ok(mover.play(col), `column ${col + 1} of ${text}`);
    w.settle();
    w.same();
  }
}

const RED_WINS = '1122334';

test('two phones play a whole game, and both see the same thing', () => {
  const w = new World();
  assert.equal(w.host.room.met, false);
  w.connect();
  assert.equal(w.host.room.met, true);
  assert.deepEqual(w.host.room.names, ['Kevin', 'Robin']);
  assert.deepEqual(w.guest.room.names, ['Kevin', 'Robin']);
  play(w, RED_WINS);
  assert.equal(stateOf(w.guest.room.table).winner, 1);
  assert.deepEqual(scoreOf(w.guest.room.table), [1, 0]);
});

test('nobody can play out of turn, in a full column or after the end', () => {
  const w = new World();
  w.connect();
  assert.equal(w.guest.play(3), false);
  assert.equal(w.host.play(3), true);
  assert.equal(w.host.play(3), false, 'a second quick tap');
  w.settle();
  play(w, '44444');
  assert.equal(w.host.play(3), false, 'a full column');
  play(w, '11223');
  assert.equal(stateOf(w.host.room.table).winner, 1);
  assert.equal(w.host.play(6), false);
  assert.equal(w.guest.play(6), false);
});

test('another game starts once both want it, and the other color goes first', () => {
  const w = new World();
  w.connect();
  play(w, RED_WINS);
  w.host.again();
  w.settle();
  assert.equal(w.host.room.table.game, 1);
  assert.equal(w.guest.theirs.again, 1);
  w.guest.again();
  w.settle();
  w.same();
  assert.equal(w.host.room.table.game, 2);
  assert.deepEqual(w.host.room.table.score, [1, 0]);
  assert.equal(stateOf(w.host.room.table).toMove, 2);
  assert.equal(w.host.play(0), false);
  play(w, RED_WINS);
  assert.deepEqual(scoreOf(w.host.room.table), [1, 1]);
});

test('both tapping Play again in the same instant starts one new game', () => {
  const w = new World();
  w.connect();
  play(w, RED_WINS);
  w.host.again();
  w.guest.again();
  w.settle();
  w.same();
  assert.equal(w.host.room.table.game, 2);
});

test('a line that dies without a word is noticed, and the game goes on over a new one', () => {
  const w = new World();
  const wire = w.connect();
  play(w, '44');
  wire.cut();
  assert.equal(w.host.play(0), true, 'the host plays on, not knowing');
  w.settle();
  assert.equal(w.guest.room.table.moves.length, 2);
  w.pass(QUIET_MS + 1000);
  assert.equal(w.guest.linked, false);
  assert.equal(w.host.theyAreHere, false);
  w.connect();
  w.same();
  assert.equal(w.guest.room.table.moves.length, 3);
  play(w, '12');
});

test('a disc dropped while offline reaches the other phone later, both ways', () => {
  for (const who of ['host', 'guest'] as const) {
    const w = new World();
    const wire = w.connect();
    play(w, who === 'host' ? '44' : '444');
    wire.cut();
    w.pass(DEAD_MS + 2000);
    assert.equal(w[who].play(6), true);
    w.pass(5000);
    w.connect();
    w.same();
    assert.equal(w.host.room.table.moves.at(-1), 6);
  }
});

test('a phone that slept does not throw away a working line', () => {
  const w = new World();
  const wire = w.connect();
  // The guest's phone is locked: it doesn't tick, but nothing is broken.
  w.now += 10_000;
  w.guest.setHere(true);
  w.settle();
  w.guest.tick();
  w.host.tick();
  w.settle();
  assert.equal(wire.up, true);
  assert.equal(w.guest.linked, true);
});

test('the other phone in the background shows as not here, and back again', () => {
  const w = new World();
  w.connect();
  assert.equal(w.host.theyAreHere, true);
  w.guest.setHere(false);
  w.settle();
  assert.equal(w.host.linked, true);
  assert.equal(w.host.theyAreHere, false);
  w.guest.setHere(true);
  w.settle();
  assert.equal(w.host.theyAreHere, true);
});

test('a page that was closed comes back with its saved copy, whichever side it is', () => {
  for (const who of ['host', 'guest'] as const) {
    const w = new World();
    w.connect();
    play(w, '4433');
    const saved = readRoom(JSON.parse(JSON.stringify(w[who].room)), w.now)!;
    w.wires[0].atHost.close();
    w[who] = w.session(saved, who);
    if (who === 'guest') w.host.play(4);
    w.connect();
    w.same();
    assert.equal(w.guest.room.table.moves.length, who === 'guest' ? 5 : 4);
    assert.deepEqual(w.ends, { host: [], guest: [] });
  }
});

test('two connections at once do no harm, and either one is enough', () => {
  const w = new World();
  const first = w.connect();
  play(w, '4');
  const second = w.connect();
  assert.ok(first.up && second.up);
  play(w, '4433');
  first.cut();
  play(w, '55');
  w.pass(DEAD_MS + 5000);
  assert.equal(w.host.theyAreHere && w.guest.theyAreHere, true);
  play(w, '66');
  assert.deepEqual(w.ends, { host: [], guest: [] });
});

test('something said earlier that arrives later changes nothing', () => {
  const w = new World();
  const wire = w.connect();
  play(w, RED_WINS);
  const old: Message[] = [];
  const late = new Wire(w, w.host, w.guest);
  w.host.open(late.atHost);
  w.guest.open({ send: (m) => old.push(m), close: () => {} });
  w.guest.again();
  w.settle();
  assert.equal(w.host.theirs.again, 1);
  w.host.receive(wire.atHost, { ...old[0], again: 0, name: 'Old name' });
  assert.equal(w.host.theirs.again, 1);
  assert.equal(w.host.room.names[1], 'Robin');
});

test('taking a disc back needs the other player to say yes', () => {
  const w = new World();
  w.connect();
  play(w, '443');
  assert.equal(w.guest.canAsk, false, 'only your own last disc');
  w.host.askBack();
  w.settle();
  assert.equal(w.guest.asked, true);
  assert.equal(w.host.room.table.moves.length, 3);
  w.guest.answerBack(true);
  w.settle();
  w.same();
  assert.deepEqual(w.host.room.table.moves, cols('44'));
  assert.equal(stateOf(w.host.room.table).toMove, 1);
  play(w, '5');

  w.host.askBack();
  w.settle();
  w.guest.answerBack(false);
  w.settle();
  assert.equal(w.host.refused, true);
  assert.equal(w.guest.asked, false);
  w.host.askBack();
  w.settle();
  assert.equal(w.guest.asked, false, 'one no is enough');
  play(w, '5');
  assert.equal(w.host.refused, false);
});

test('playing on answers a question about the last disc', () => {
  const w = new World();
  w.connect();
  play(w, '4');
  w.host.askBack();
  w.settle();
  play(w, '4');
  assert.equal(w.host.room.ask, null);
  assert.equal(w.guest.asked, false);
  // And it can't be asked once the game is over.
  play(w, '11223');
  assert.equal(stateOf(w.host.room.table).over, true);
  w.host.askBack();
  w.settle();
  assert.equal(w.guest.asked, false);
});

test('a third phone is turned away while both are there', () => {
  const w = new World();
  w.connect();
  play(w, '4');
  const ends: string[] = [];
  const third = new Session(newRoom('ABCD2345', 2, 'Sam', w.now), { now: () => w.now, changed: () => {}, ended: (why, name) => ends.push(`${why} ${name}`) });
  w.connect(third);
  assert.deepEqual(ends, ['full Robin']);
  play(w, '4');
  assert.deepEqual(w.ends, { host: [], guest: [] });
});

test('going on from another phone is offered when the first one is away', () => {
  const w = new World();
  w.connect();
  play(w, '443');
  w.wires[0].cut();
  w.pass(DEAD_MS + 2000);
  const ends: string[] = [];
  const events = { now: () => w.now, changed: () => {}, ended: (why: string, name: string) => ends.push(`${why} ${name}`) };
  w.connect(new Session(newRoom('ABCD2345', 2, '', w.now), events));
  assert.deepEqual(ends, ['taken Robin']);

  const other = new Session(newRoom('ABCD2345', 2, 'Robin', w.now), events);
  other.take = true;
  w.connect(other);
  assert.equal(ends.length, 1);
  assert.deepEqual(other.room.table.moves, cols('443'));
  assert.equal(other.play(0), true);
  w.settle();
  assert.equal(w.host.room.table.moves.length, 4);
  // The first phone wakes up. It has lost its seat, and doesn't fight over it by itself.
  w.connect();
  assert.deepEqual(w.ends.guest, ['full Robin']);
});

test('a page left open behind another one can be replaced, but only on request', () => {
  const w = new World();
  w.connect();
  w.guest.setHere(false);
  w.settle();
  const ends: string[] = [];
  const events = { now: () => w.now, changed: () => {}, ended: (why: string, name: string) => ends.push(`${why} ${name}`) };
  w.connect(new Session(newRoom('ABCD2345', 2, '', w.now), events));
  assert.deepEqual(ends, ['taken Robin']);
  const again = new Session(newRoom('ABCD2345', 2, 'Robin', w.now), events);
  again.take = true;
  w.connect(again);
  assert.deepEqual(w.ends.guest, ['taken Robin']);
  assert.equal(w.host.theyAreHere, true);
});

test('before a disc is dropped, whoever opens the link last gets the seat', () => {
  const w = new World();
  w.connect();
  w.wires[0].cut();
  w.pass(DEAD_MS + 2000);
  const other = w.session(newRoom('ABCD2345', 2, 'Sam', w.now), 'guest');
  w.connect(other);
  assert.deepEqual(w.host.room.names, ['Kevin', 'Sam']);
  assert.deepEqual(w.ends, { host: [], guest: [] });
});

test('leaving tells the other phone', () => {
  for (const who of ['host', 'guest'] as const) {
    const w = new World();
    w.connect();
    play(w, '4');
    w[who].leave();
    w.settle();
    assert.deepEqual(w.ends[who === 'host' ? 'guest' : 'host'], ['left']);
    assert.equal(w[who === 'host' ? 'guest' : 'host'].play(3), false);
  }
});

test('a page of another version is told so', () => {
  const w = new World();
  const wire = new Wire(w, w.host, w.guest);
  w.host.open(wire.atHost);
  w.host.receive(wire.atHost, { t: 'sync', v: 99, token: 'x'.repeat(24), name: 'New', table: { something: 'else' } });
  w.guest.open(wire.atGuest);
  w.settle();
  assert.deepEqual(w.ends.guest, ['version']);
  assert.equal(w.host.room.met, false);
});

test('a bad line: thousands of random drops, sleeps, reloads and taps never split the game', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const roll = dice(seed);
    const pick = (n: number) => Math.floor(roll() * n);
    const w = new World();
    for (let step = 0; step < 250; step++) {
      const who = roll() < 0.5 ? 'host' : 'guest';
      const s = w[who];
      switch (pick(12)) {
        case 0: w.wires.at(-1)?.cut(); break;
        case 1: w.wires.at(-1)?.atHost.close(); break;
        case 2: case 3: w.connect(); break;
        case 4: w.pass(1000 * (1 + pick(20)), ...(roll() < 0.3 ? [s] : [])); break;
        case 5: w[who] = w.session(readRoom(JSON.parse(JSON.stringify(s.room)), w.now)!, who); w.wires.forEach((x) => x.cut()); break;
        case 6: s.again(); break;
        case 7: s.askBack(); break;
        case 8: s.answerBack(roll() < 0.5); break;
        default: s.play(pick(7));
      }
      // Some messages are late, some arrive now.
      if (roll() < 0.7) w.settle();
      // At any moment, one copy is an earlier version of the other.
      const [a, b] = [w.host.room.table, w.guest.room.table];
      if (compare(a, b) === 0) assert.deepEqual(a, b, `seed ${seed}, step ${step}`);
    }
    w.connect();
    w.pass(6000);
    w.same();
    assert.deepEqual(w.ends, { host: [], guest: [] }, `seed ${seed}`);
  }
});

test('nothing odd from another phone or from storage gets in', () => {
  const table = (patch: object): Table | null => readTable({ ...FIRST_TABLE, ...patch });
  assert.deepEqual(table({ moves: cols('4455') })?.moves, cols('4455'));
  for (const bad of [
    { moves: cols('4444444') }, { moves: [9] }, { moves: ['3'] }, { moves: [1.5] }, { moves: 'abc' }, { moves: cols(`${RED_WINS}4`) },
    { game: 0 }, { game: 1.5 }, { game: '2' }, { takebacks: -1 }, { score: [1, 0] }, { score: [0] }, { score: ['a', 0] }, { score: [-1, 0] },
  ]) assert.equal(table(bad), null, JSON.stringify(bad));
  for (const bad of [null, 'hello', [], {}, { t: 'sync' }, { t: 'sync', v: 1, table: {} }, { t: 'bye' }, { t: 'bye', why: 'because' }]) {
    assert.equal(readMessage(bad), null, JSON.stringify(bad));
  }
  const long = readMessage({ t: 'sync', v: 1, name: `  ${'x'.repeat(5000)}`, table: FIRST_TABLE });
  assert.equal(long?.name?.length, 14);

  const room = newRoom('ABCD2345', 1, 'Kevin', 1000);
  assert.deepEqual(readRoom(JSON.parse(JSON.stringify(room)), 2000), room);
  assert.equal(readRoom({ ...room, code: 'abc' }, 2000), null);
  assert.equal(readRoom(room, 1001 + KEEP_ROOM_MS), null);
  assert.equal(readRoom({ ...room, table: { ...FIRST_TABLE, moves: [7] } }, 2000), null);
});

test('codes and links', () => {
  for (let i = 0; i < 200; i++) {
    const code = newCode();
    assert.ok(isCode(code));
    assert.ok([...code].every((c) => CODE_ALPHABET.includes(c)));
  }
  assert.equal(normalizeCode(' abcd-2345 '), 'ABCD2345');
  assert.equal(joinLink('ABCD2345', 'https://bell-kevin.github.io/connect4game/?x=1#top'), 'https://bell-kevin.github.io/connect4game/?join=ABCD2345');
  assert.equal(codeInLink('https://bell-kevin.github.io/connect4game/?join=abcd2345'), 'ABCD2345');
  assert.equal(codeInLink('https://bell-kevin.github.io/connect4game/?join=no'), null);
  assert.equal(codeInLink('https://bell-kevin.github.io/connect4game/'), null);
  assert.equal(starterOf(1), 1);
  assert.equal(starterOf(2), 2);
  assert.equal(dropIn(FIRST_TABLE, 7), null);
});

test('messages on the backup are locked with the code, and only the same code opens them', async () => {
  const { key, topic } = await keysFor('ABCD2345');
  const again = await keysFor('ABCD2345');
  const other = await keysFor('ABCD2346');
  assert.equal(again.topic, topic);
  assert.notEqual(other.topic, topic);
  const text = await lock(key, { hello: 'Zoë' });
  assert.ok(!text.includes('hello'));
  assert.deepEqual(await unlock(again.key, text), { hello: 'Zoë' });
  assert.equal(await unlock(other.key, text), null);
  for (const bad of [null, 5, '', 'not base64!', 'AAAA', `${text.slice(0, -8)}AAAAAAA=`, 'A'.repeat(9000)]) assert.equal(await unlock(key, bad), null);
});
