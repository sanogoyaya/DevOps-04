"""JWT check (claims: sub, role, exp), shared secret JWT_SECRET.

The gateway already checks the token; the service checks it again so it
is never exposed without protection (defence in depth).
"""
from functools import wraps

import jwt
from flask import current_app, g, jsonify, request


def require_role(*roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            if not header.startswith("Bearer "):
                return jsonify(error="missing token"), 401
            try:
                claims = jwt.decode(header[7:],
                                    current_app.config["JWT_SECRET"],
                                    algorithms=["HS256"])
            except jwt.PyJWTError:
                return jsonify(error="invalid token"), 401
            if roles and claims.get("role") not in roles:
                return jsonify(error="forbidden"), 403
            g.user_id, g.role = claims["sub"], claims.get("role")
            return fn(*args, **kwargs)
        return wrapper
    return decorator
