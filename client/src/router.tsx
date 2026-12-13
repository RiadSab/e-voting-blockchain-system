import { createBrowserRouter } from "react-router-dom";

// Every page loads on its own, so the vote page never downloads sign-in code.
export const router = createBrowserRouter([
  {
    lazy: async () => ({ Component: (await import("./ui/AnonymousLayout")).AnonymousLayout }),
    children: [
      { path: "/verify/:address?", lazy: async () => ({ Component: (await import("./pages/VerifyPage")).VerifyPage }) },
      {
        path: "/elections/:id/vote",
        lazy: async () => ({ Component: (await import("./pages/VotePage")).VotePage }),
      },
    ],
  },
  {
    lazy: async () => ({ Component: (await import("./ui/Layout")).AccountLayout }),
    children: [
      { path: "/", lazy: async () => ({ Component: (await import("./pages/HomePage")).HomePage }) },
      {
        path: "/elections",
        lazy: async () => ({ Component: (await import("./pages/ElectionsPage")).ElectionsPage }),
      },
      {
        path: "/elections/:id",
        lazy: async () => ({ Component: (await import("./pages/ElectionPage")).ElectionPage }),
      },
      {
        path: "/elections/:id/results",
        lazy: async () => ({ Component: (await import("./pages/ResultsPage")).ResultsPage }),
      },
      {
        lazy: async () => {
          const { RequireRole } = await import("./ui/RequireRole");
          return { element: <RequireRole role="VOTER" /> };
        },
        children: [
          {
            path: "/elections/:id/register",
            lazy: async () => ({ Component: (await import("./pages/RegisterPage")).RegisterPage }),
          },
        ],
      },
      {
        lazy: async () => {
          const { RequireRole } = await import("./ui/RequireRole");
          return { element: <RequireRole role="ADMIN" /> };
        },
        children: [
          { path: "/admin", lazy: async () => ({ Component: (await import("./pages/admin/AdminPage")).AdminPage }) },
          {
            path: "/admin/elections/new",
            lazy: async () => ({ Component: (await import("./pages/admin/NewElectionPage")).NewElectionPage }),
          },
        ],
      },
      { path: "*", lazy: async () => ({ Component: (await import("./pages/NotFoundPage")).NotFoundPage }) },
    ],
  },
]);
