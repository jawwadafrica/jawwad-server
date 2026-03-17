import crypto from "crypto";
import dotenv from "dotenv";
import express from "express";
import admin from "firebase-admin";

dotenv.config();

const router = express.Router();

router.use(
  express.raw({
    type: "application/json",
  })
);

function getFirebaseServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!raw) {
    throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON in .env");
  }

  const parsed = JSON.parse(raw);

  if (parsed.private_key) {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }

  return parsed;
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(getFirebaseServiceAccount()),
  });
}

const db = admin.firestore();

function verifyShopifyWebhook(req) {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  const hmacHeader = req.get("X-Shopify-Hmac-Sha256");

  if (!secret || !hmacHeader) {
    return false;
  }

  const digest = crypto
    .createHmac("sha256", secret)
    .update(req.body)
    .digest("base64");

  try {
    return crypto.timingSafeEqual(
      Buffer.from(digest, "utf8"),
      Buffer.from(hmacHeader, "utf8")
    );
  } catch {
    return false;
  }
}

router.post("/orders-paid", async (req, res) => {
  try {
    const valid = verifyShopifyWebhook(req);

    if (!valid) {
      console.log("orders-paid webhook: invalid signature");
      return res.status(401).send("Invalid webhook signature");
    }

    const payload = JSON.parse(req.body.toString("utf8"));

    const email = String(payload?.email || "").trim().toLowerCase();
    const shopifyOrderId = String(payload?.admin_graphql_api_id || payload?.id || "");
    const shopifyOrderName = String(payload?.name || "");
    const financialStatus = String(payload?.financial_status || "paid");
    const fulfillmentStatus = payload?.fulfillment_status || null;

    console.log("========== ORDERS PAID WEBHOOK ==========");
    console.log("email:", email);
    console.log("shopifyOrderId:", shopifyOrderId);
    console.log("shopifyOrderName:", shopifyOrderName);
    console.log("financialStatus:", financialStatus);
    console.log("fulfillmentStatus:", fulfillmentStatus);

    if (!email) {
      console.log("No email in webhook payload");
      console.log("========================================");
      return res.status(200).send("No email, ignored");
    }

    const ordersSnap = await db
      .collectionGroup("orders")
      .where("email", "==", email)
      .where("status", "==", "pending_checkout")
      .get();

    console.log("matching pending orders:", ordersSnap.size);

    if (ordersSnap.empty) {
      console.log("No pending app orders found for email:", email);
      console.log("========================================");
      return res.status(200).send("No pending app order matched");
    }

    const sortedDocs = ordersSnap.docs.sort((a, b) => {
      const aDate = a.data()?.createdAt?.toDate?.()?.getTime?.() || 0;
      const bDate = b.data()?.createdAt?.toDate?.()?.getTime?.() || 0;
      return bDate - aDate;
    });

    const targetDoc = sortedDocs[0];

    console.log("Updating Firestore path:", targetDoc.ref.path);

    await targetDoc.ref.update({
      status: "paid",
      shopifyOrderId,
      shopifyOrderName,
      financialStatus,
      fulfillmentStatus,
      paidAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    console.log("ORDER PAID UPDATED IN FIRESTORE");
    console.log("========================================");

    return res.status(200).send("OK");
  } catch (error) {
    console.error("orders-paid webhook error:", error);
    return res.status(500).send("Server error");
  }
});

export default router;