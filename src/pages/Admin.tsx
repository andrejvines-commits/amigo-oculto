import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, isLocalMode, PublicGroup } from '../api';
import { forgetGroup, saveGroup } from '../groupHistory';

interface AdminData {
  group: PublicGroup;
  participants: { id: string; name: string; claimed: boolean; accessToken?: string }[];
  limits: { min: number; max: number };
}

export default function Admin({ code, token }: { code: string; token: string }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [recovery, setRecovery] = useState<{ giver: string; receiver: string }[] | null>(null);

  const load = useCallback(async () => {
    try {
      const adminData = await api<AdminData>('admin_get', { code, adminToken: token });
      setData(adminData);
      saveGroup({ code, adminToken: token, name: adminData.group.name });
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [code, token]);

  useEffect(() => { void load(); }, [load]);

  async function run(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError('');
    try {
      await api(action, { code, adminToken: token, ...extra });
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await run('admin_add_participant', { name: newName })) setNewName('');
  }

  async function remove(id: string) {
    await run('admin_remove_participant', { participantId: id });
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label} copiado.`);
    } catch {
      setCopied('Não foi possível copiar automaticamente; selecione e copie o texto.');
    }
  }

  async function deleteGroup() {
    if (!window.confirm('Excluir o grupo apagará participantes e resultados definitivamente. Continuar?')) return;
    if (await run('admin_delete_group')) {
      forgetGroup(code);
      window.location.hash = '#/';
    }
  }

  async function recoverDraw() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ pairs: { giver: string; receiver: string }[] }>(
        'local_recover_draw',
        { code, adminToken: token },
      );
      setRecovery(result.pairs);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyRecovery() {
    if (!recovery) return;
    await copy(recovery.map((pair) => `${pair.giver} tirou ${pair.receiver}`).join('\n'), 'Lista da recuperação');
  }

  function downloadRecovery() {
    if (!recovery) return;
    const text = recovery.map((pair) => `${pair.giver} tirou ${pair.receiver}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `amigo-oculto-${code}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const base = window.location.href.split('#')[0];
  const shareLink = `${base}#/g/${code}`;
  const adminLink = `${base}#/admin/${code}/${token}`;

  if (!data) return error ? <p role="alert" className="alert error">{error}</p> : <p>Carregando…</p>;

  const { group, participants, limits } = data;
  const canDraw = !group.drawn && participants.length >= limits.min;

  return (
    <section aria-labelledby="titulo">
      <h1 id="titulo">{group.name}</h1>
      <p className="hint">
        {[group.eventDate && `Data: ${new Date(group.eventDate + 'T12:00:00').toLocaleDateString('pt-BR')}`,
          group.suggestedValue && `Valor sugerido: ${group.suggestedValue}`].filter(Boolean).join(' · ')}
      </p>
      {group.rules && <p>Regras: {group.rules}</p>}

      <div role="alert">{error && <p className="alert error">{error}</p>}</div>
      <p role="status" className="hint">{copied}</p>

      <div className="card">
        <h2>Links</h2>
        {isLocalMode && <p className="alert warn">Neste modelo, o link só abre o grupo no mesmo navegador e dispositivo. Para testar outra pessoa, abra uma nova aba no mesmo navegador.</p>}
        <label>Link para os participantes (compartilhe)
          <input readOnly value={shareLink} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <button type="button" className="secondary" onClick={() => copy(shareLink, 'Link dos participantes')}>Copiar link dos participantes</button>
        <label>Seu link de administração (secreto)
          <input readOnly value={adminLink} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <button type="button" className="secondary" onClick={() => copy(adminLink, 'Link de administração')}>Copiar link de administração</button>
        <p className="hint">Guarde o link de administração: ele é a única forma de voltar a esta página. Não o compartilhe.</p>
      </div>

      {group.drawn ? (
        <p className="alert ok" role="status">
          <strong>Sorteio realizado.</strong> A lista de participantes está bloqueada e o sorteio não pode ser refeito.{' '}
          {isLocalMode ? 'No modelo local, os resultados não são protegidos de quem usa este navegador.' : 'Os resultados individuais não são exibidos ao organizador.'} {participants.filter((p) => p.claimed).length} de {participants.length} participantes já consultaram o resultado.
        </p>
      ) : (
        <p className="alert warn">
          <strong>Atenção:</strong> ao iniciar o sorteio, a lista de participantes não poderá mais ser editada e o sorteio não poderá ser refeito.
        </p>
      )}

      <div className="card">
        <h2>Participantes ({participants.length})</h2>
        {!group.drawn && (
          <form onSubmit={add} className="inline">
            <label>Novo participante
              <input required maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
            </label>
            <button type="submit" disabled={busy}>Adicionar</button>
          </form>
        )}
        {participants.length === 0 ? <p>Nenhum participante ainda.</p> : (
          <ul className="list">
            {participants.map((p) => (
              <li key={p.id} className="participant-row">
                <div className="participant-heading">
                  <span>{p.name}</span>
                  {group.drawn ? (
                    <span className={p.claimed ? 'tag ok' : 'tag'}>
                      {p.claimed ? 'Resultado consultado' : 'Aguardando'}
                    </span>
                  ) : (
                    <button type="button" className="link" disabled={busy} onClick={() => remove(p.id)} aria-label={`Remover ${p.name}`}>Remover</button>
                  )}
                </div>
                {p.accessToken && (
                  <div className="participant-link">
                    <label className="sr-only" htmlFor={`link-${p.id}`}>Link individual de {p.name}</label>
                    <input id={`link-${p.id}`} readOnly
                      value={`${base}#/g/${encodeURIComponent(code)}/p/${encodeURIComponent(p.id)}/${encodeURIComponent(p.accessToken)}`}
                      onFocus={(e) => e.currentTarget.select()} />
                    <button type="button" className="secondary" aria-label={`Copiar link de ${p.name}`}
                      onClick={() => copy(
                        `${base}#/g/${encodeURIComponent(code)}/p/${encodeURIComponent(p.id)}/${encodeURIComponent(p.accessToken!)}`,
                        `Link de ${p.name}`,
                      )}>Copiar link</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {!group.drawn && participants.length < limits.min && <p className="hint">Mínimo de {limits.min} participantes para sortear.</p>}
      </div>

      {!group.drawn && (
        <div className="card">
          <h2>Iniciar sorteio</h2>
          <label className="check">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            Entendo que, depois de iniciar, não poderei editar participantes nem refazer o sorteio.
          </label>
          <button type="button" disabled={!canDraw || !confirm || busy} onClick={() => run('admin_start_draw')}>
            {busy ? 'Sorteando…' : 'Iniciar sorteio'}
          </button>
        </div>
      )}

      {isLocalMode && group.drawn && (
        <div className="card">
          <h2>Recuperar distribuição do sorteio</h2>
          <p className="hint">Disponível somente neste navegador, pois o modelo local não envia o sorteio para um servidor.</p>
          <button type="button" disabled={busy} onClick={recoverDraw}>
            {busy ? 'Recuperando…' : 'Mostrar quem tirou quem'}
          </button>
          {recovery && (
            <>
              <ul className="list">
                {recovery.map((pair) => (
                  <li key={pair.giver}><strong>{pair.giver}</strong> tirou <strong>{pair.receiver}</strong></li>
                ))}
              </ul>
              <div className="row">
                <button type="button" className="secondary" onClick={copyRecovery}>Copiar lista em texto</button>
                <button type="button" className="secondary" onClick={downloadRecovery}>Baixar lista TXT</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="card">
        <h2>Privacidade</h2>
        <p className="hint">Não coletamos telefones. Os nomes são marcados quando o resultado é consultado. Ao fim do evento, exclua o grupo para apagar todos os dados.</p>
        <button type="button" className="danger" disabled={busy} onClick={deleteGroup}>Excluir grupo e todos os dados</button>
      </div>
    </section>
  );
}
