#!/bin/sh
kill -STOP $$
shift
exec "$@"
