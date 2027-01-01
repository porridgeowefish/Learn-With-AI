import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  EnterIcon, ExitIcon, GearIcon, MixerHorizontalIcon, PersonIcon, QuestionMarkCircledIcon, UpdateIcon,
} from '@radix-ui/react-icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { t } from '@/shared/lib/i18n';
import s from './CloudAccount.module.css';

type Props = {
  name?: string;
  busy: boolean;
  message: string;
  onOpen: () => void;
  onAccount: () => void;
  onSignOut: (onSuccess: () => void) => Promise<void>;
};

function Avatar({ name }: { name?: string }) {
  if (!name) return <span className={s.avatar} aria-hidden="true"><PersonIcon /></span>;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  return <span className={s.avatar} data-signed-in aria-hidden="true">{initials}</span>;
}

export function AccountMenu({ name, busy, message, onOpen, onAccount, onSignOut }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const openAtEnd = useRef(false);
  const id = useId();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  function focusEdge(last: boolean) {
    const items = menu.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:enabled');
    if (items?.length) items[last ? items.length - 1 : 0].focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (open) focusEdge(openAtEnd.current);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function go(path: string) {
    close();
    navigate(path);
  }
  function keys(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(menu.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]:enabled'));
    const index = items.findIndex(item => item === document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  }

  return <div ref={root} className={s.anchor}>
    <button ref={trigger} type="button" className={s.trigger} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => {
        openAtEnd.current = false;
        if (!open) onOpen();
        setOpen(!open);
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          openAtEnd.current = event.key === 'ArrowUp';
          if (open) return focusEdge(openAtEnd.current);
          onOpen();
          setOpen(true);
        } else if (event.key === 'Escape' && open) {
          event.stopPropagation();
          close();
        }
      }}>
      <Avatar name={name}/>
      <span className={s.accountName}>{name || t('登录')}</span>
    </button>
    {open && <div ref={menu} id={id} role="menu" aria-label={t('账号菜单')} className={s.menu} onKeyDown={keys}>
      <div className={s.identity} role="presentation">
        <Avatar name={name}/>
        <div><span className={s.accountName}>{name || t('访客')}</span><small>{name ? t('已登录') : t('未登录')}</small></div>
      </div>
      <hr/>
      {name
        ? <button type="button" role="menuitem" onClick={() => { close(); onAccount(); }}><PersonIcon/>{t('我的账号')}</button>
        : <button type="button" role="menuitem" onClick={() => go('/login')}><EnterIcon/>{t('登录')}</button>}
      <button type="button" role="menuitem" onClick={() => go('/preferences')}><MixerHorizontalIcon/>{t('学习偏好')}</button>
      <button type="button" role="menuitem" onClick={() => go('/settings')}><GearIcon/>{t('设置')}</button>
      <hr/>
      <button type="button" role="menuitem" onClick={() => go('/settings?section=tutorial')}><QuestionMarkCircledIcon/>{t('使用教程')}</button>
      <button type="button" role="menuitem" onClick={() => go('/settings?section=about')}><UpdateIcon/>{t('版本与更新')}</button>
      {name && <button type="button" role="menuitem" disabled={busy} onClick={() => void onSignOut(() => {
        if (menu.current) close();
      })}><ExitIcon/>{t('退出登录')}</button>}
      {message && <p className={s.caption} role="status">{message}</p>}
    </div>}
  </div>;
}
