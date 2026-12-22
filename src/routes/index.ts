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

import { globalRateLimit } from "../middleware/rate-limit.middleware.js";

const router = Router();

// Health Check
router.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    reason: "SERVER_HEALTHY",
    message: "Backend Framework is running.",
  });
});

// General API Rate Limit
router.use(globalRateLimit);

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

router.use("/auth", authRoutes);

// General Routes
router.use("/departments", departmentsRoutes);
router.use("/academic-years", academicYearsRoutes);
router.use("/sections", sectionsRoutes);
router.use("/students", studentsRoutes);
router.use("/voting-rooms", votingRoomsRoutes);
router.use("/candidates", candidatesRoutes);
router.use("/admin", adminDashboardRoutes);

router.use("/student-voting", studentVotingRoutes);

router.use("/admin/results", adminResultsRoutes);
router.use("/student/results", studentResultsRoutes);

export default router;
