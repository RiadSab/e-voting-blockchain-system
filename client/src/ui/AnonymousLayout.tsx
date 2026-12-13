import { Outlet, useMatch } from "react-router-dom";

// No sign-in code here: this page must not know who is voting.
export function AnonymousLayout() {
  const verifying = useMatch("/verify/*");
  return (
    <>
      <header className="header">
        <div className="header-inner">
          <a className="brand" href="/">
            <img src="/favicon.svg" alt="" />
            E-Vote
          </a>
          <span className="account">{verifying ? "Public check, open to anyone" : "Private voting, no account used"}</span>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
