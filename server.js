import dotenv from "dotenv";
import express from "express";
import webhooksRouter from "./webhooks.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "jawwad-orders-webhook-bridge",
  });
});

app.use("/webhooks", webhooksRouter);

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});