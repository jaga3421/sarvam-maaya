import type { ReactNode } from "react";
import styles from "./frame.module.css";

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">{children}</svg>;

export const HomeIcon = () => <Icon><path d="M3.5 11.5L12 4l8.5 7.5M6 9.8V20h12V9.8M10 20v-5.5h4V20" /></Icon>;
export const PlanIcon = () => <Icon><path d="M8.5 12h7M8.5 6.5v11M15.5 6.5v11M5 8.5v7M19 8.5v7M2 12h3M19 12h3" /></Icon>;
export const CallIcon = () => (
  <Icon><path d="M7.6 3.8l2.2 4.6-2 1.9a12.6 12.6 0 0 0 5.9 5.9l1.9-2 4.6 2.2v2.8a1.8 1.8 0 0 1-2 1.8A15.4 15.4 0 0 1 3 5.8a1.8 1.8 0 0 1 1.8-2z" /></Icon>
);
/** Somebody in the picture of a camera. */
export const SpotterIcon = () => <Icon><path d="M3.5 8V5.5a2 2 0 0 1 2-2H8M16 3.5h2.5a2 2 0 0 1 2 2V8M20.5 16v2.5a2 2 0 0 1-2 2H16M8 20.5H5.5a2 2 0 0 1-2-2V16" /><circle cx="12" cy="9" r="2.2" /><path d="M7.8 16.5a4.2 4.2 0 0 1 8.4 0" /></Icon>;
export const ChatIcon = () => <Icon><path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.7v-3.7h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 9h8M8 12.3h5" /></Icon>;
export const SettingsIcon = () => <Icon><circle cx="12" cy="12" r="3" /><path d="M10.2 4.8L10.4 2.1L13.6 2.1L13.8 4.8L15.8 5.7L17.9 3.9L20.1 6.1L18.3 8.2L19.2 10.2L21.9 10.4L21.9 13.6L19.2 13.8L18.3 15.8L20.1 17.9L17.9 20.1L15.8 18.3L13.8 19.2L13.6 21.9L10.4 21.9L10.2 19.2L8.2 18.3L6.1 20.1L3.9 17.9L5.7 15.8L4.8 13.8L2.1 13.6L2.1 10.4L4.8 10.2L5.7 8.2L3.9 6.1L6.1 3.9L8.2 5.7Z" /></Icon>;
export const MenuIcon = () => <Icon><path d="M4 6.5h16M4 12h16M4 17.5h16" /></Icon>;
