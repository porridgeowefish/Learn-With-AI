import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/shared/primitive/Button';
import { Modal } from '@/shared/primitive/Modal';
import { collectionKey, redeemTreasure, rewardActivityNames, thumbnail, tierNames, treasureName, tierTextColor, type Collection, type ExchangeMode, type ExchangeQuote, type RewardExchange } from './api';
import s from './ExchangeCabinet.module.css';
import { t, formatLocale } from '@/shared/lib/i18n';

export const exchangeNumber = new Intl.NumberFormat('zh-CN');

export function ExchangeHistory({ exchange, open, close }: { exchange: RewardExchange; open: boolean; close: () => void }) {
  return <Modal open={open} onOpenChange={value => { if (!value) close(); }} title={t('兑换记录')} description={t('查看宝石与额度的到账记录。')}>
    {exchange.history.length === 0 ? <p className={s.muted}>{t('暂无兑换记录。')}</p> : <ul className={s.history}>{exchange.history.map(row => <li key={row.id}>
      <div><strong>{row.name} ×{row.quantity}</strong><time dateTime={row.time}>{new Date(row.time).toLocaleString(formatLocale())}</time></div>
      <span>{row.mode === 'gem' ? t('−{p0} 学习积分', { p0: exchangeNumber.format(row.amount) }) : t('+{p0} 模型额度', { p0: exchangeNumber.format(row.amount) })}</span>
    </li>)}</ul>}
  </Modal>;
}

export function ExchangeCabinet({ collection, exchange, mode, setMode, initialItem, store }: {
  collection: Collection; exchange: RewardExchange; mode: ExchangeMode; setMode: (mode: ExchangeMode) => void; initialItem?: string; store: boolean;
}) {
  const [selected, setSelected] = useState(initialItem ?? 'rose-quartz');
  const [quantity, setQuantity] = useState(1);
  const [quote, setQuote] = useState<(ExchangeQuote & { name: string; amount: number })>();
  const [notice, setNotice] = useState('');
  const [showItem, setShowItem] = useState(!!initialItem);
  const queryClient = useQueryClient();
  const { points, policy, used } = exchange;
  const purchases = mode === 'gem';
  const prices = purchases ? policy.prices : policy.values;
  const remaining = Math.max(0, policy.weeklyLimit - used);
  const available = new Map<string, number>();
  for (const reward of collection.rewards) {
    if (reward.eligible && !reward.redeemed) available.set(reward.itemId, (available.get(reward.itemId) ?? 0) + 1);
  }
  const items = collection.catalog.filter(item => item.kind === 'gem' && prices[item.tier - 1] > 0 && (purchases || available.has(item.id)));
  if (!purchases) items.sort((a, b) => (available.get(b.id) ?? 0) - (available.get(a.id) ?? 0));
  const chosen = items.find(item => item.id === selected) ?? items[0];
  const price = chosen ? prices[chosen.tier - 1] : 0;
  const owned = chosen ? available.get(chosen.id) ?? 0 : 0;
  const limit = Math.min(99, purchases ? (price ? Math.floor(points / price) : 0) : owned);
  const count = Math.min(quantity, Math.max(1, limit));
  const amount = count * price;
  const reason = purchases ? (points < amount ? t('还差 {p0} 学习积分', { p0: exchangeNumber.format(amount - points) }) : '') :
    (amount > remaining ? t('超过本周剩余可兑额度。') : '');
  const mutation = useMutation({
    mutationFn: (selection: ExchangeQuote & { name: string; amount: number }) => {
      const { id, itemId, mode, quantity, version } = selection;
      return redeemTreasure({ id, itemId, mode, quantity, version });
    },
    onSuccess: (next, submitted) => {
      queryClient.setQueryData(collectionKey, next);
      const receipt = next.exchange?.history.find(row => row.id === submitted.id);
      if (receipt) setNotice(submitted.mode === 'gem' ? t('已收藏 {p0} ×{p1}', { p0: receipt.name, p1: receipt.quantity }) : t('已到账 {p0} 模型额度', { p0: exchangeNumber.format(receipt.amount) }));
      setQuantity(1);
      setQuote(undefined);
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey: collectionKey }); },
  });
  const quoteChanged = !!quote && quote.version !== policy.version;

  function selectMode(next: ExchangeMode) {
    setMode(next);
    setQuantity(1);
    setNotice('');
    setShowItem(false);
  }

  const receipt = chosen && <aside className={s.summary} aria-label={t('兑换明细')}>
    <div className={s.itemHero}><img src={thumbnail(chosen.id)} alt="" /></div>
    <div className={s.summaryHeading}><h2>{treasureName(chosen)}</h2><span style={{ color: tierTextColor(chosen.tier) }}>{tierNames[chosen.tier - 1]}</span></div>
    <label className={s.quantity}>{t('数量')}<select value={count} onChange={event => setQuantity(Number(event.target.value))}>
      {Array.from({ length: Math.max(1, limit) }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}{t(' 颗')}</option>)}
    </select></label>
    <dl className={s.receipt}>
      <div><dt>{t('消耗')}</dt><dd>{purchases ? t('{p0} 学习积分', { p0: exchangeNumber.format(amount) }) : t('{p0} 颗{p1}', { p0: count, p1: chosen.name })}</dd></div>
      <div><dt>{t('兑换后')}{purchases ? t('积分') : t('额度')}</dt><dd>{reason ? '—' : exchangeNumber.format(purchases ? points - amount : exchange.credits + amount)}</dd></div>
    </dl>
    {reason && <p className={s.muted}>{reason}</p>}
    <Button variant="primary" disabled={!!reason} onClick={() => { mutation.reset(); setQuote({ mode, itemId: chosen.id, quantity: count, version: policy.version, id: crypto.randomUUID(), name: chosen.name, amount }); setShowItem(false); }}>
      {purchases ? t('兑换这款宝石') : t('兑换 {p0} 模型额度', { p0: exchangeNumber.format(amount) })}
    </Button>
  </aside>;

  return <section className={s.cabinet} aria-label={t('宝石兑换')}>
    <div className={s.toolbar}>
      <nav className={s.modes} aria-label={t('兑换方式')}>
        <button type="button" aria-pressed={purchases} onClick={() => selectMode('gem')}>{t('积分换宝石')}</button>
        <button type="button" aria-pressed={!purchases} onClick={() => selectMode('credit')}>{t('宝石换额度')}</button>
      </nav>
      {!purchases && <span className={s.muted}>{t('本周还可兑换 ')}<strong>{exchangeNumber.format(remaining)}</strong>{t(' 模型额度')}</span>}
    </div>
    {notice && <p className={s.success} role="status">{notice}</p>}
    {chosen ? <div className={`${s.body} ${store ? s.store : ''}`}>
      <div className={s.shelf}>
        {items.map(item => <button type="button" key={item.id} className={s.specimen} aria-pressed={store ? undefined : chosen.id === item.id} onClick={() => { setSelected(item.id); setQuantity(1); setShowItem(true); }}>
          <img src={thumbnail(item.id)} alt="" /><span className={s.rarity} style={{ color: tierTextColor(item.tier) }}>{tierNames[item.tier - 1]}</span>
          <strong>{treasureName(item)}</strong><span className={s.price}>{exchangeNumber.format(prices[item.tier - 1])} {purchases ? t('积分') : t('额度 / 颗')}</span>
          {!purchases && <span>{t('持有 ')}{available.get(item.id)}{t(' 颗')}</span>}
        </button>)}
      </div>
      {!store && receipt}
    </div> : <p className={s.empty}>{purchases ? t('目前没有开放积分兑换的宝石。') : t('目前没有可以换额度的宝石。')}</p>}
    {store && <Modal open={showItem && !!chosen} onOpenChange={setShowItem} title={t('兑换明细')} description={t('选择数量并核对兑换后的余额。')} size="sm">{receipt}</Modal>}
    <details className={s.rules}><summary>{t('学习积分怎么获得')}</summary>
      <ul>{rewardActivityNames.map((name, index) => <li key={name}>{t(name)} · +{policy.earn[index]}{t(' 分 · 每天最多 ')}{policy.dailyCounts[index]}{t(' 次')}</li>)}</ul>
      <p>{t('每天最多获得 ')}{policy.dailyLimit}{t(' 学习积分。')}</p>
    </details>
    <Modal open={!!quote} onOpenChange={open => { if (!open && !mutation.isPending) setQuote(undefined); }} title={t('确认兑换')} description={t('兑换后会更新余额与收藏数量。')} size="sm"
      footer={<><Button disabled={mutation.isPending} onClick={() => setQuote(undefined)}>{t('取消')}</Button><Button variant="primary" disabled={quoteChanged} loading={mutation.isPending} onClick={() => { if (quote) mutation.mutate(quote); }}>{t('确认兑换')}</Button></>}>
      <p>{quote && (quote.mode === 'gem' ? t('使用 {p0} 学习积分，兑换 {p1} ×{p2}。', { p0: exchangeNumber.format(quote.amount), p1: quote.name, p2: quote.quantity }) :
        t('使用 {p0} ×{p1}，兑换 {p2} 模型额度。图鉴保留发现记录。', { p0: quote.name, p1: quote.quantity, p2: exchangeNumber.format(quote.amount) }))}</p>
      {quoteChanged && <p role="alert">{t('规则已更新，请关闭后按最新价格重新确认。')}</p>}
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    </Modal>
  </section>;
}
