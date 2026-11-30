import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import multer from "multer";

const uploadDirectory = path.resolve("public", "uploads", "products");
const extensionsByMimeType = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const upload = multer({
  storage: multer.diskStorage({
    destination(_req, _file, callback) {
      fs.mkdir(uploadDirectory, { recursive: true }, (error) => {
        callback(error, uploadDirectory);
      });
    },
    filename(_req, file, callback) {
      const extension = extensionsByMimeType[file.mimetype];
      callback(null, `${randomBytes(16).toString("hex")}${extension}`);
    },
  }),
  fileFilter(_req, file, callback) {
    if (!extensionsByMimeType[file.mimetype]) {
      const error = new Error("Upload a JPG, PNG, WEBP, or GIF image");
      error.code = "INVALID_PRODUCT_IMAGE";
      callback(error);
      return;
    }
    callback(null, true);
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
});

export const uploadProductImage = (req, res, next) => {
  upload.single("product_image")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const isFileTooLarge = error.code === "LIMIT_FILE_SIZE";
      return res.status(isFileTooLarge ? 413 : 400).json({
        message: isFileTooLarge
          ? "Product image must be 5 MB or smaller"
          : error.message,
      });
    }
    if (error.code === "INVALID_PRODUCT_IMAGE") {
      return res.status(400).json({ message: error.message });
    }
    return next(error);
  });
};
