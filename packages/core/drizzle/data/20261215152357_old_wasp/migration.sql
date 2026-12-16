DROP INDEX IF EXISTS `idx_request_logs_logical_model`;--> statement-breakpoint
CREATE INDEX `idx_request_logs_logical_model_time` ON `request_logs` (`logicalModelId`,`createdTime`);
