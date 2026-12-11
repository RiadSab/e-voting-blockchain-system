import { Link } from "react-router-dom";

export const NotFoundPage = () => (
  <div className="page narrow stack">
    <h1>Page not found</h1>
    <Link to="/elections">See elections</Link>
  </div>
);
