import { createContext, StrictMode, useContext, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import { readSession, writeSession } from './api.js';
import Events from './Events.jsx';
import Seats from './Seats.jsx';
import Login from './Login.jsx';
import Tickets from './Tickets.jsx';
import Admin from './Admin.jsx';
import './styles.css';

const SessionContext = createContext();
export const useSession = () => useContext(SessionContext);

function Top() {
  const { session, setSession } = useSession();
  return (
    <header className="top">
      <Link to="/" className="brand">SeatLock</Link>
      <nav>
        {session?.user.role === 'admin' && <Link to="/admin">Add event</Link>}
        {session ? (
          <>
            <Link to="/tickets">My tickets</Link>
            <button className="link" onClick={() => setSession(null)}>Log out</button>
          </>
        ) : (
          <Link to="/login">Log in</Link>
        )}
      </nav>
    </header>
  );
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0); // braces matter: newer Chrome returns a promise here
  }, [pathname]);
  return null;
}

function App() {
  const [session, set] = useState(readSession);
  const setSession = (s) => {
    writeSession(s);
    set(s);
  };
  return (
    <SessionContext.Provider value={{ session, setSession }}>
      <BrowserRouter>
        <ScrollTop />
        <Top />
        <main>
          <Routes>
            <Route path="/" element={<Events />} />
            <Route path="/events/:id" element={<Seats />} />
            <Route path="/login" element={<Login />} />
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<p>Page not found. <Link to="/">See events</Link></p>} />
          </Routes>
        </main>
        <footer>A portfolio demo. The events are made up and no real money is taken.</footer>
      </BrowserRouter>
    </SessionContext.Provider>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
