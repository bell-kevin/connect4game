import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { MAX_NAME, cleanName } from '../lib/match.ts';
import { checkConnection } from '../online/check.ts';
import type { CheckResult } from '../online/check.ts';
import { CODE_LENGTH, isCode, joinLink, normalizeCode, spacedCode } from '../online/room.ts';
import type { Room } from '../online/room.ts';
import { Dialog } from './Dialog.tsx';
import { SendIcon } from './Icons.tsx';

function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <label className="text-field">
      <span>Your name, if you like</span>
      <input
        type="text" value={value} maxLength={MAX_NAME} autoComplete="off" autoCapitalize="words" spellCheck={false}
        enterKeyHint="done" onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Asks this device's own connection whether online play should work on it. */
function ConnectionCheck() {
  const [state, setState] = useState<'idle' | 'busy' | CheckResult>('idle');
  const run = () => {
    setState('busy');
    checkConnection().then(setState, () => setState({ browser: false, server: false, direct: false, backup: false }));
  };
  if (state === 'idle') return <button type="button" className="link-button" onClick={run}>Check this device's connection</button>;
  if (state === 'busy') return <p className="note" role="status">Checking. This takes up to 10 seconds.</p>;
  const { browser, server, direct, backup } = state;
  const straight = browser && server && direct;
  const verdict =
    straight && backup ? 'All good. This device can connect directly, and the backup works too.'
    : straight ? "Should be fine. This device can connect directly, but the backup isn't answering right now."
    : backup ? 'Good to go. A direct connection may not work here, and then your moves take the backup way.'
    : "Online play doesn't work here right now. Check your internet connection, or try again later.";
  return (
    <div role="status">
      <p className="note"><strong>{verdict}</strong></p>
      <button type="button" className="link-button" onClick={run}>Check again</button>
    </div>
  );
}

interface OnlineProps {
  name: string;
  saved: Room | null;
  onClose: () => void;
  onHost: (name: string) => void;
  onJoin: (code: string, name: string) => void;
  onReturn: (room: Room) => void;
}

/** Starts an online game, joins one with a code, or goes back to the last one. */
export function OnlineDialog({ name: first, saved, onClose, onHost, onJoin, onReturn }: OnlineProps) {
  const [name, setName] = useState(first);
  const [code, setCode] = useState('');
  const [complain, setComplain] = useState(false);

  const join = (event: FormEvent) => {
    event.preventDefault();
    // A whole link pasted in here works too.
    const typed = normalizeCode(code.includes('join=') ? code.slice(code.indexOf('join=') + 5) : code);
    if (isCode(typed)) onJoin(typed, cleanName(name));
    else setComplain(true);
  };
  const them = saved ? saved.names[saved.me === 1 ? 1 : 0] : '';

  return (
    <Dialog title="Play online" onClose={onClose}>
      <p>Play someone anywhere, each on your own phone or computer. It's free, and nobody has to sign up for anything.</p>
      {saved && (
        <button type="button" className="button soft wide" onClick={() => onReturn(saved)}>
          Go back to your game{them ? ` with ${them}` : ''}
        </button>
      )}
      <NameField value={name} onChange={setName} />
      <button type="button" className="button primary wide" onClick={() => onHost(cleanName(name))}>Start a game and get a link</button>

      <form onSubmit={join} className="join">
        <label className="text-field">
          <span>Got a code from someone?</span>
          <input
            type="text" className="code-input" value={code} placeholder="ABCD 2345" maxLength={200} aria-invalid={complain}
            autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="go"
            onChange={(e) => { setCode(e.target.value); setComplain(false); }}
          />
        </label>
        <button type="submit" className="button soft">Join</button>
      </form>
      {complain && <p className="note complaint" role="alert">A code has {CODE_LENGTH} letters and numbers.</p>}

      <details>
        <summary>How it works, and what the free services see</summary>
        <p>
          The two devices talk straight to each other. To find each other they use free public services: PeerJS introduces
          them, and Google and Cloudflare tell each device its own internet address.
        </p>
        <p>
          When the two can't connect directly, which happens on mobile data, a backup takes over: a few public Nostr relays
          pass the messages along.
        </p>
        <p>
          These services see your internet address and when you play. Your names and moves are encrypted on the way. As in a
          video call, the other player's device learns your internet address too.
        </p>
        <p>
          Other people run these services, with no promise that they're always up. If online play fails, try again later.
          Playing on one phone and against the computer don't need them.
        </p>
      </details>
      <ConnectionCheck />
    </Dialog>
  );
}

/** The link to send, while the other seat is empty. */
export function InviteDialog({ code, onClose, onCancel }: { code: string; onClose: () => void; onCancel: () => void }) {
  const link = joinLink(code, window.location.href);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const canShare = typeof navigator.share === 'function';

  useEffect(() => {
    if (copied !== 'yes') return;
    const t = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('yes');
    } catch {
      field.current?.select();
      setCopied('no');
    }
  };
  const share = () => {
    navigator.share({ title: 'Connect 4', text: 'Play Connect 4 with me', url: link }).catch((e: unknown) => {
      // Closing the share sheet is not a problem; anything else leaves copying as the way.
      if ((e as { name?: string }).name !== 'AbortError') void copy();
    });
  };

  return (
    <Dialog title="Send this link" onClose={onClose}>
      <p>The game starts when the other person opens it on their own phone or computer.</p>
      <input ref={field} type="text" className="link-field" readOnly value={link} aria-label="Link to the game" onFocus={(e) => e.target.select()} />
      <div className="button-row">
        {canShare && <button type="button" className="button primary" onClick={share}><SendIcon />Share</button>}
        <button type="button" className={`button ${canShare ? 'soft' : 'primary'}`} onClick={() => void copy()}>
          {copied === 'yes' ? 'Copied' : 'Copy the link'}
        </button>
      </div>
      <p className="sr-only" role="status">{copied === 'yes' ? 'Copied the link.' : ''}</p>
      {copied === 'no' && <p className="note" role="status">Your browser didn't allow copying. The link is selected, so you can copy it yourself.</p>}
      <p className="code-line">Or tell them the code <strong className="code">{spacedCode(code)}</strong></p>
      <p className="note">Come back to this page after you send it. It has to be open for them to get in.</p>
      <button type="button" className="link-button danger" onClick={onCancel}>Call it off</button>
    </Dialog>
  );
}

export function LeaveDialog({ them, onStay, onLeave }: { them: string; onStay: () => void; onLeave: () => void }) {
  return (
    <Dialog title="Leave this game?" onClose={onStay}>
      <p>That ends it for {them} too. The games you've finished stay in Past games.</p>
      <div className="button-row">
        <button type="button" className="button soft" onClick={onStay}>Keep playing</button>
        <button type="button" className="button danger" onClick={onLeave}>Leave</button>
      </div>
    </Dialog>
  );
}

/** This player's name, and a few facts about the connection. */
export function YouDialog({ name: first, code, path, onSave, onClose }: {
  name: string;
  code: string;
  path: 'direct' | 'backup' | null;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(first);
  return (
    <Dialog title="Your online game" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); onSave(cleanName(name)); }}>
        <NameField value={name} onChange={setName} />
        <button type="submit" className="button primary wide">Save</button>
      </form>
      <p className="note after">
        The code of this game is <strong>{spacedCode(code)}</strong>.
        {path === 'direct' && ' The two devices are connected directly.'}
        {path === 'backup' && ' The two devices are connected through the backup.'}
      </p>
    </Dialog>
  );
}
