// Small icons drawn here, so no icon library is needed. They follow the text's color.
import type { ReactNode } from 'react';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {children}
    </svg>
  );
}

export const UndoIcon = () => <Icon><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Icon>;
export const RedoIcon = () => <Icon><path d="m15 14 5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></Icon>;
export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;
export const OnlineIcon = () => <Icon><rect x="3" y="3.5" width="7.5" height="13" rx="1.8" /><rect x="13.5" y="7.5" width="7.5" height="13" rx="1.8" /><path d="M13 5.2c2 0 3.6.2 4.4 1M11 18.8c-2 0-3.6-.2-4.4-1" /></Icon>;
export const LeaveIcon = () => <Icon><path d="M14 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H14" /><path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5" /></Icon>;
export const SendIcon = () => <Icon><circle cx="6" cy="12" r="2.6" /><circle cx="17.5" cy="5.5" r="2.6" /><circle cx="17.5" cy="18.5" r="2.6" /><path d="m8.3 10.7 6.9-3.9M8.3 13.3l6.9 3.9" /></Icon>;
export const HintIcon = () => <Icon><path d="M9 18h6M10 21h4" /><path d="M8.5 14.5A6 6 0 1 1 15.5 14.5c-.6.5-1 1.2-1 2V18h-5v-1.5c0-.8-.4-1.5-1-2Z" /></Icon>;
export const HistoryIcon = () => <Icon><path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2L3.5 8.3" /><path d="M3.5 3.5v4.8h4.8M12 7.5V12l3 2" /></Icon>;
export const HelpIcon = () => <Icon><circle cx="12" cy="12" r="9" /><path d="M9.3 9.3a2.8 2.8 0 0 1 5.4 1c0 1.8-2.7 2.2-2.7 4M12 17.3v.1" /></Icon>;
export const CloseIcon = () => <Icon><path d="M6 6l12 12M18 6 6 18" /></Icon>;
export const PlayIcon = () => <Icon><path d="M8 5.5v13l10.5-6.5Z" /></Icon>;
export const AgainIcon = () => <Icon><path d="M20 12a8 8 0 1 1-2.5-5.8L20 8.5" /><path d="M20 4v4.5h-4.5" /></Icon>;
export const BackIcon = () => <Icon><path d="m15 5-7 7 7 7" /></Icon>;
export const NextIcon = () => <Icon><path d="m9 5 7 7-7 7" /></Icon>;
export const GearIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5" />
    <circle cx="12" cy="12" r="6.6" />
  </Icon>
);
