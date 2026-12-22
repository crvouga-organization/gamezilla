export type NotificationSource = {
  readonly namespace: string;
  readonly type: string;
  readonly id: string;
};

export function buildNotificationId(
  source: NotificationSource,
  userId: string
): string {
  return `${source.namespace}:${source.type}:${source.id}:${userId}`;
}

export function notificationCardTestId(source: NotificationSource): string {
  return `notification-card-${source.namespace}-${source.type}-${source.id}`;
}

export function notificationCardOpenTestId(source: NotificationSource): string {
  return `${notificationCardTestId(source)}-open`;
}
