DROP INDEX IF EXISTS `idx_attempt_usages_created_time`;--> statement-breakpoint
DROP INDEX IF EXISTS `idx_request_attributes_created_time`;--> statement-breakpoint
DROP INDEX IF EXISTS `idx_request_usages_created_time`;--> statement-breakpoint
CREATE INDEX `idx_attempt_usages_created_time` ON `attempt_usages` (`createdTime`,`attemptId`,`type`,`value`);--> statement-breakpoint
CREATE INDEX `idx_request_attributes_key_created_time` ON `request_attributes` (`key`,`createdTime`,`requestId`,`value`);--> statement-breakpoint
CREATE INDEX `idx_request_usages_created_time` ON `request_usages` (`createdTime`,`requestId`,`type`,`value`);
