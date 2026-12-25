import type { Session } from "@gearshelf/shared";
import { useState } from "react";
import { loadSession, saveSession } from "./api.js";
import { Bookings } from "./Bookings.js";
import { Browse } from "./Browse.js";
import { SignIn } from "./SignIn.js";

type View = "browse" | "bookings" | "signin";

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [view, setView] = useState<View>("browse");

  const changeSession = (next: Session | null) => {
    saveSession(next);
    setSession(next);
    setView("browse");
  };

  const tab = (target: View, label: string) => (
    <button className={view === target ? "tab active" : "tab"} onClick={() => setView(target)}>
      {label}
    </button>
  );

  return (
    <>
      <header>
        <strong>GearShelf</strong>
        <nav>
          {tab("browse", "Browse")}
          {session && tab("bookings", session.user.role === "clerk" ? "All bookings" : "My bookings")}
        </nav>
        {session ? (
          <div className="account">
            <span>
              {session.user.email} · {session.user.role}
            </span>
            <button onClick={() => changeSession(null)}>Sign out</button>
          </div>
        ) : (
          <div className="account">{tab("signin", "Sign in")}</div>
        )}
      </header>
      <main>
        {view === "signin" && <SignIn onSession={changeSession} />}
        {view === "browse" && <Browse user={session?.user ?? null} onSignIn={() => setView("signin")} />}
        {view === "bookings" && session && <Bookings />}
      </main>
    </>
  );
}
