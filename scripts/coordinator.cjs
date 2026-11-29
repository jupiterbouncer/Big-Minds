"use strict";
// Run only in a trusted operator environment with Firebase Admin credentials.
const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
async function main() {
  const [action, uid] = process.argv.slice(2);
  if (!uid || !["grant", "revoke"].includes(action))
    throw new Error(
      "Usage: node scripts/coordinator.cjs grant|revoke FIREBASE_AUTH_UID",
    );
  if (!process.env.FIREBASE_PROJECT_ID)
    throw new Error(
      "Set FIREBASE_PROJECT_ID to the intended Firebase project first.",
    );
  const auth = getAuth(initializeApp({projectId: process.env.FIREBASE_PROJECT_ID, credential: applicationDefault()}));
  const user = await auth.getUser(uid);
  const claims = { ...user.customClaims };
  if (action === "grant") {
    if (
      !user.providerData.some((provider) => provider.providerId === "password")
    )
      throw new Error("Choose an email/password coordinator account.");
    claims.admin = true;
  } else delete claims.admin;
  await auth.setCustomUserClaims(uid, claims);
  if (action === "revoke") await auth.revokeRefreshTokens(uid);
  console.log(
    "Updated coordinator access on",
    process.env.FIREBASE_PROJECT_ID,
    "for UID",
    uid,
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
