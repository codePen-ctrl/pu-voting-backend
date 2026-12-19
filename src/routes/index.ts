import { Router } from "express";
import { checkDatabaseConnection } from "../database/connection";

import authRoutes from "./auth.routes";
import departmentsRoutes from "./departments.routes";
import academicYearsRoutes from "./academic-years.routes";
import sectionsRoutes from "./sections.routes.js";
import studentsRoutes from "./students.routes.js";
import votingRoomsRoutes from "./voting-rooms.routes.js";
import candidatesRoutes from "./candidates.routes.js";
import adminDashboardRoutes from "./admin-dashboard.routes.js";
import studentVotingRoutes from "./student-voting.routes.js";
import adminResultsRoutes from "./admin-results.routes.js";
import studentResultsRoutes from "./student-results.routes.js";

import {
  globalRateLimit,
  authRateLimit,
  votingRateLimit,
  resultsRateLimit,
} from "../middleware/rate-limit.middleware";

const router = Router();

// General API Rate Limit
router.use(globalRateLimit);

// Health Check
router.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    reason: "SERVER_HEALTHY",
    message: "Backend Framework is running.",
  });
});

// Database Health Check
router.get("/health/database", async (_req, res, next) => {
  try {
    await checkDatabaseConnection();

    res.status(200).json({
      success: true,
      reason: "DATABASE_CONNECTED",
      message: "MySQL connection successful.",
    });
  } catch (error) {
    next(error);
  }
});

// Authentication (10 requests / 15 minutes)
router.use("/auth", authRateLimit, authRoutes);

// General Routes
router.use("/departments", departmentsRoutes);
router.use("/academic-years", academicYearsRoutes);
router.use("/sections", sectionsRoutes);
router.use("/students", studentsRoutes);
router.use("/voting-rooms", votingRoomsRoutes);
router.use("/candidates", candidatesRoutes);
router.use("/admin", adminDashboardRoutes);

// Voting (10 requests / 15 minutes)
router.use("/student-voting", votingRateLimit, studentVotingRoutes);

// Results (100 requests / 15 minutes)
router.use("/admin/results", resultsRateLimit, adminResultsRoutes);
router.use("/student/results", resultsRateLimit, studentResultsRoutes);

export default router;
