
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { readFileSync } from "fs";
import path from "path";

let serviceAccount;

if (process.env.FIREBASE_PROJECT_ID) {
  // Render environment variables
  serviceAccount = {
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  };
} else {
  // Local development using serviceAccountKey.json
  const serviceAccountPath = path.resolve(
    process.cwd(),
    "config/serviceAccountKey.json"
  );

  serviceAccount = JSON.parse(
    readFileSync(serviceAccountPath, "utf8")
  );
}

const firebaseAdminApp =
  getApps().length === 0
    ? initializeApp({
        credential: cert(serviceAccount),
      })
    : getApps()[0];

const adminAuth = getAuth(firebaseAdminApp);

export { adminAuth };
