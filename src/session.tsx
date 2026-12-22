import { ConvexProviderWithAuthKit } from "@convex-dev/workos";
import { AuthKitProvider, useAuth } from "@workos-inc/authkit-react";
import { ConvexProviderWithAuth, type ConvexReactClient } from "convex/react";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { localTestToken, workosClientId } from "./config";
import { navigate } from "./lib/router";

type Session = {
  /** "off": this deployment has no WorkOS key, so nobody can sign in. */
  mode: "workos" | "local" | "off";
  name: string | null;
  signIn: () => void;
  signOut: () => void;
};

const nothing = () => {};
const SessionContext = createContext<Session>({ mode: "off", name: null, signIn: nothing, signOut: nothing });
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  if (localTestToken) return <LocalTestSession client={client}>{children}</LocalTestSession>;
  if (!workosClientId) {
    return (
      <ConvexProviderWithAuth client={client} useAuth={useNoAuth}>
        {children}
      </ConvexProviderWithAuth>
    );
  }
  return (
    <AuthKitProvider
      clientId={workosClientId}
      redirectUri={`${window.location.origin}/callback`}
      // WorkOS asks for this without a custom sign-in domain: a browser blocks its cookie on
      // this address. The refresh token is then in local storage, behind the content policy.
      devMode
      // Always go home. The state value in the address is not signed, so it is ignored.
      onRedirectCallback={() => navigate("/", { replace: true })}
    >
      <ConvexProviderWithAuthKit client={client} useAuth={useAuth}>
        <WorkosSession>{children}</WorkosSession>
      </ConvexProviderWithAuthKit>
    </AuthKitProvider>
  );
}

function WorkosSession({ children }: { children: ReactNode }) {
  const { user, signIn, signOut } = useAuth();
  const value = useMemo<Session>(
    () => ({
      mode: "workos",
      name: user?.firstName ?? user?.email ?? null,
      signIn: () => void signIn(),
      signOut: () => void signOut({ returnTo: window.location.origin }),
    }),
    [user, signIn, signOut],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

function useNoAuth() {
  return useMemo(
    () => ({ isLoading: false, isAuthenticated: false, fetchAccessToken: async () => null }),
    [],
  );
}

function useLocalTestAuth() {
  return useMemo(
    () => ({ isLoading: false, isAuthenticated: true, fetchAccessToken: async () => localTestToken ?? null }),
    [],
  );
}

function LocalTestSession({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  return (
    <SessionContext value={{ mode: "local", name: "Local test", signIn: nothing, signOut: nothing }}>
      <ConvexProviderWithAuth client={client} useAuth={useLocalTestAuth}>
        {children}
      </ConvexProviderWithAuth>
    </SessionContext>
  );
}
