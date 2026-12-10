import { Router, type RequestHandler } from "express";
import multer from "multer";
import { validateOpenApi } from "../controllers/openApiController";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
  },
});

const handleMultipartUpload: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) {
    return next();
  }

  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          error: {
            code: "FILE_TOO_LARGE",
            message: "The uploaded specification exceeds the 2 MB limit.",
          },
        });
      }
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_UPLOAD",
          message: "The upload must contain one file in the 'file' field.",
        },
      });
    }
    if (error) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_UPLOAD",
          message: "The uploaded file could not be processed.",
        },
      });
    }
    return next();
  });
};

const openApiRoutes = Router();

openApiRoutes.post("/validate", handleMultipartUpload, validateOpenApi);

export default openApiRoutes;
