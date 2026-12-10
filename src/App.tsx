import { useEffect, useState } from 'react';
import Home from './pages/Home';
import Admin from './pages/Admin';
import Participant from './pages/Participant';
import { isConfigured, isLocalMode } from './api';

function parseHash(hash: string): 
  | { page: 'participant'; code: string; participantId?: string; accessToken?: string }
  | { page: 'admin'; code: string; token: string }
  | { page: 'home' } {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'g' && parts[1] && parts[2] === 'p' && parts[3] && parts[4] && parts.length === 5) {
    return { page: 'participant' as const, code: parts[1], participantId: parts[3], accessToken: parts[4] };
  }
  if (parts[0] === 'g' && parts[1] && parts[2] === 'p' && parts[3] && parts.length === 4) {
    return { page: 'participant' as const, code: parts[1], participantId: parts[3] };
  }
  if (parts[0] === 'g' && parts[1]) return { page: 'participant' as const, code: parts[1] };
  if (parts[0] === 'admin' && parts[1] && parts[2]) return { page: 'admin' as const, code: parts[1], token: parts[2] };
  return { page: 'home' as const };
}

export default function App() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return (
    <>
      <a className="skip" href="#conteudo">Ir para o conteúdo</a>
      <div className="festive-sky" aria-hidden="true">
        {Array.from({ length: 14 }, (_, index) => (
          <span key={index} className={`snowflake snowflake-${(index % 5) + 1}`}>✦</span>
        ))}
      </div>
      <header className="topbar">
        <a href="#/" className="brand"><span aria-hidden="true">🎁</span> Amigo Oculto</a>
      </header>
      <main id="conteudo" tabIndex={-1}>
        {!isConfigured && (
          <p role="alert" className="alert error">
            Configuração inválida. Veja como configurar o Supabase no README.
          </p>
        )}
        {isLocalMode && (
          <p className="alert warn">
            <strong>Modelo local para demonstração:</strong> dados e resultados ficam neste navegador, sem proteção contra quem usa o dispositivo.
            Os links não compartilham dados com outros dispositivos. Use apenas nomes fictícios.
          </p>
        )}
        {route.page === 'home' && <Home />}
        {route.page === 'admin' && <Admin code={route.code} token={route.token} />}
        {route.page === 'participant' && (
          <Participant
            key={`${route.code}:${route.participantId ?? ''}:${route.accessToken ?? ''}`}
            code={route.code}
            participantId={route.participantId}
            accessToken={route.accessToken}
          />
        )}
      </main>
      <footer>
        <p>Usamos apenas os nomes cadastrados para realizar o sorteio e controlar a consulta do resultado.</p>
      </footer>
    </>
  );
}
