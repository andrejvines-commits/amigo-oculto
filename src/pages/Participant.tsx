import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, isLocalMode, PublicGroup, ResultData } from '../api';

type Step = 'loading' | 'choose' | 'result' | 'error';

export default function Participant({
  code,
  participantId,
  accessToken,
}: {
  code: string;
  participantId?: string;
  accessToken?: string;
}) {
  const sessionKey = `ao-session-${code}`;
  const [step, setStep] = useState<Step>('loading');
  const [group, setGroup] = useState<PublicGroup | null>(null);
  const [name, setName] = useState('');
  const [individualClaimed, setIndividualClaimed] = useState(false);
  const [result, setResult] = useState<ResultData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (participantId && !isLocalMode) {
          if (!accessToken) throw new Error('Este link individual está incompleto.');
        }
        const g = await api<PublicGroup>('group_info', { code });
        if (cancelled) return;
        setGroup(g);
        if (participantId) {
          const participant = await api<{ name: string; claimed: boolean }>(
            isLocalMode ? 'local_participant_info' : 'participant_link_info',
            { code, participantId, accessToken },
          );
          if (cancelled) return;
          setName(participant.name);
          setIndividualClaimed(participant.claimed);
        }
        const individualSessionKey = participantId ? `ao-session-${code}-${participantId}` : '';
        const token = participantId
          ? sessionStorage.getItem(individualSessionKey)
          : sessionStorage.getItem(sessionKey);
        if (g.drawn && token) {
          try {
            const existing = await api<ResultData>('get_result', { sessionToken: token });
            if (cancelled) return;
            setResult(existing);
            setStep('result');
            return;
          } catch (e) {
            if (e instanceof Error && 'code' in e && e.code === 'unauthorized') {
              if (!participantId) sessionStorage.removeItem(sessionKey);
            } else {
              throw e;
            }
          }
        }
        if (!cancelled) setStep('choose');
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Não foi possível carregar o grupo.');
          setStep('error');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [code, participantId, sessionKey]);

  useEffect(() => { headingRef.current?.focus(); }, [step]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name) return;
    setBusy(true);
    setError('');
    const individualSessionKey = participantId ? `ao-session-${code}-${participantId}` : '';
    const token = participantId
      ? sessionStorage.getItem(individualSessionKey) ?? createSessionToken()
      : sessionStorage.getItem(sessionKey) ?? createSessionToken();
    if (participantId) sessionStorage.setItem(individualSessionKey, token);
    else sessionStorage.setItem(sessionKey, token);
    try {
      const r = await api<ResultData>('claim_result', {
        code,
        name,
        participantId,
        accessToken,
        sessionToken: token,
      });
      setResult(r);
      setStep('result');
    } catch (e) {
      if (!participantId && e instanceof Error && 'code' in e && e.code === 'already_claimed') sessionStorage.removeItem(sessionKey);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'loading') return <p>Carregando…</p>;
  if (step === 'error' || !group) {
    return <section><h1>Não foi possível abrir o grupo</h1><p role="alert">{error}</p></section>;
  }

  const participants = group.participants ?? [];
  const available = participants.filter((p) => !p.claimed);

  return (
    <section aria-labelledby="titulo">
      <h1 id="titulo" ref={headingRef} tabIndex={-1}>{group.name}</h1>
      <p className="hint">
        {[group.eventDate && `Data: ${new Date(group.eventDate + 'T12:00:00').toLocaleDateString('pt-BR')}`,
          group.suggestedValue && `Valor sugerido: ${group.suggestedValue}`].filter(Boolean).join(' · ')}
      </p>
      {group.rules && <p>Regras: {group.rules}</p>}

      <div role="alert">{error && <p className="alert error">{error}</p>}</div>
      {!group.drawn && <p className="alert warn">O organizador ainda não realizou o sorteio. Volte mais tarde com este mesmo link.</p>}

      {group.drawn && step === 'choose' && (
        <form onSubmit={submit} className="card">
          <h2>Veja seu amigo oculto</h2>
          {participantId ? (
            <>
              <p>Este link é para <strong>{name}</strong>.</p>
              {individualClaimed ? (
                <p role="status">Este nome já foi marcado em outra sessão ou a consulta expirou. Fale com o organizador.</p>
              ) : (
                <>
                  <p className="hint">Ao tocar no botão, seu nome ficará marcado e seu resultado aparecerá nesta tela.</p>
                  <button type="submit" disabled={busy || !name}>{busy ? 'Abrindo seu resultado…' : 'Ver meu resultado'}</button>
                </>
              )}
            </>
          ) : available.length > 0 ? (
            <>
              <label>Selecione seu nome na lista
                <select required value={name} onChange={(e) => setName(e.target.value)}>
                  <option value="">Escolha seu nome</option>
                  {participants.map((p) => (
                    <option key={p.name} value={p.name} disabled={p.claimed}>
                      {p.name}{p.claimed ? ' — já marcado' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <p className="hint">
                Ao tocar no botão, seu nome ficará marcado e seu resultado aparecerá nesta tela. Não enviaremos SMS.
              </p>
              <p className="alert warn">
                Privacidade: sem confirmação por telefone, qualquer pessoa com o link pode selecionar um nome ainda disponível e ver o resultado. Escolha apenas o seu nome. Depois de marcado, o nome não poderá ser usado de novo.
              </p>
              <button type="submit" disabled={busy || !name}>{busy ? 'Abrindo seu resultado…' : 'Ver meu resultado'}</button>
            </>
          ) : (
            <p role="status">Todos os nomes já foram marcados. Se você ainda não viu seu resultado, fale com o organizador.</p>
          )}
        </form>
      )}

      {step === 'result' && result && (
        <div className="card result">
          <p className="reveal-label">Seu amigo oculto é</p>
          <div className="reveal-name" role="status" aria-live="polite">
            <span className="reveal-sparkles" aria-hidden="true">🎁 ✨ 🎁</span>
            <p className="reveal" data-testid="resultado">{result.receiver}</p>
          </div>
          <p className="reveal-privacy">Guarde segredo! Seu nome foi marcado e este resultado não será sorteado novamente.</p>
        </div>
      )}
    </section>
  );
}

function createSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
