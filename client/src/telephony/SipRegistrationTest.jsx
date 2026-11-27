
import { useState } from "react";
import { UserAgent, Registerer } from "sip.js";

export default function SipRegistrationTest() {
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("Not connected");
  const [error, setError] = useState("");
  const [connection, setConnection] = useState(null);

  const handleRegister = async () => {
    if (!password.trim()) {
      setError("Enter the SIP password.");
      return;
    }

    setError("");
    setStatus("Connecting...");

    let userAgent;

    try {
      const uri = UserAgent.makeURI("sip:6001@habeshatele.tech");

      if (!uri) {
        throw new Error("Invalid SIP address.");
      }

      userAgent = new UserAgent({
        uri,
        transportOptions: {
          server: "wss://habeshatele.tech/ws",
        },
        authorizationUsername: "6001",
        authorizationPassword: password,
        sessionDescriptionHandlerFactoryOptions: {
          constraints: {
            audio: true,
            video: false,
          },
        },
      });

      const registerer = new Registerer(userAgent);

      registerer.stateChange.addListener((state) => {
        setStatus(String(state));
      });

      await userAgent.start();

      setStatus("WebSocket connected. Registering SIP...");
      await registerer.register();

      setConnection({ userAgent, registerer });
    } catch (err) {
      setStatus("Registration failed");
      setError(err.message || "Unable to connect to Asterisk.");

      if (userAgent) {
        try {
          await userAgent.stop();
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
  };

  const handleUnregister = async () => {
    if (!connection) return;

    try {
      await connection.registerer.unregister();
      await connection.userAgent.stop();
      setConnection(null);
      setPassword("");
      setStatus("Disconnected");
    } catch (err) {
      setError(err.message || "Unable to disconnect.");
    }
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white flex items-center justify-center p-5">
      <div className="w-full max-w-md rounded-2xl bg-gray-900 border border-gray-700 p-6">
        <h1 className="text-2xl font-bold mb-2">
          HabeshaTele SIP Test
        </h1>

        <p className="text-gray-400 text-sm mb-6">
          Test browser registration with Asterisk.
        </p>

        <div className="mb-4">
          <label className="block text-sm mb-2">
            SIP Username
          </label>
          <input
            value="6001"
            readOnly
            className="w-full rounded-lg bg-gray-800 border border-gray-700 p-3 text-white"
          />
        </div>

        <div className="mb-4">
          <label className="block text-sm mb-2">
            SIP Password
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter SIP password"
            autoComplete="off"
            className="w-full rounded-lg bg-gray-800 border border-gray-700 p-3 text-white"
          />
        </div>

        <div className="rounded-lg bg-gray-800 p-3 mb-4">
          <p className="text-sm text-gray-400">Registration status</p>
          <p className="font-semibold mt-1">{status}</p>
        </div>

        {error && (
          <p className="text-red-400 text-sm mb-4 break-words">
            {error}
          </p>
        )}

        {!connection ? (
          <button
            onClick={handleRegister}
            disabled={status === "Connecting..." || status.includes("Registering")}
            className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 p-3 font-semibold"
          >
            Connect SIP
          </button>
        ) : (
          <button
            onClick={handleUnregister}
            className="w-full rounded-lg bg-red-600 hover:bg-red-700 p-3 font-semibold"
          >
            Disconnect SIP
          </button>
        )}
      </div>
    </div>
  );
}
