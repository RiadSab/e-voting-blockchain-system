import { Outlet } from "react-router-dom";

// No sign-in code here: this page must not know who is voting.
export function AnonymousLayout() {
  return (
    <>
      <header className="header">
        <div className="header-inner">
          <a className="brand" href="/">
            <img src="/favicon.svg" alt="" />
            E-Vote
          </a>
          <span className="account">Private voting, no account used</span>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
