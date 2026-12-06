import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  let authService: AuthService;
  let usersService: {
    findByEmailWithPassword: ReturnType<typeof vi.fn>;
    createUser: ReturnType<typeof vi.fn>;
  };
  let jwtService: {
    signAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    usersService = {
      findByEmailWithPassword: vi.fn(),
      createUser: vi.fn(),
    };
    jwtService = {
      signAsync: vi.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    authService = moduleRef.get(AuthService);
  });

  describe('register', () => {
    it('hashes the password and creates a USER by default', async () => {
      usersService.findByEmailWithPassword.mockResolvedValue(null);
      const createdUser = {
        id: 1,
        email: 'alice@example.com',
        name: 'Alice',
        role: 'USER' as const,
        createdAt: new Date(),
      };
      usersService.createUser.mockResolvedValue(createdUser);

      const result = await authService.register({
        email: 'alice@example.com',
        password: 'Password123!',
        name: 'Alice',
      });

      expect(result).toEqual(createdUser);
      expect(usersService.createUser).toHaveBeenCalledTimes(1);
      const createCall = usersService.createUser.mock.calls[0][0] as {
        email: string;
        passwordHash: string;
        name: string;
        role: string;
      };
      expect(createCall.role).toBe('USER');
      expect(createCall.passwordHash).not.toBe('Password123!');
      expect(await bcrypt.compare('Password123!', createCall.passwordHash)).toBe(true);
    });

    it('throws ConflictException when email already exists', async () => {
      usersService.findByEmailWithPassword.mockResolvedValue({
        id: 1,
        email: 'alice@example.com',
        name: 'Alice',
        role: 'USER',
        password: 'hashed-password',
        createdAt: new Date(),
      });

      await expect(
        authService.register({
          email: 'alice@example.com',
          password: 'Password123!',
          name: 'Alice',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('returns an access_token and safe user when credentials are valid', async () => {
      const passwordHash = await bcrypt.hash('Password123!', 4);
      const createdAt = new Date();
      usersService.findByEmailWithPassword.mockResolvedValue({
        id: 7,
        email: 'alice@example.com',
        name: 'Alice',
        role: 'USER',
        password: passwordHash,
        createdAt,
      });
      jwtService.signAsync.mockResolvedValue('signed-jwt-token');

      const result = await authService.login({
        email: 'alice@example.com',
        password: 'Password123!',
      });

      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: 7,
        email: 'alice@example.com',
        role: 'USER',
      });
      expect(result).toEqual({
        access_token: 'signed-jwt-token',
        user: {
          id: 7,
          email: 'alice@example.com',
          name: 'Alice',
          role: 'USER',
          createdAt,
        },
      });
    });

    it('throws UnauthorizedException when password is wrong', async () => {
      const passwordHash = await bcrypt.hash('Password123!', 4);
      usersService.findByEmailWithPassword.mockResolvedValue({
        id: 7,
        email: 'alice@example.com',
        name: 'Alice',
        role: 'USER',
        password: passwordHash,
        createdAt: new Date(),
      });

      await expect(
        authService.login({
          email: 'alice@example.com',
          password: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException when user does not exist', async () => {
      usersService.findByEmailWithPassword.mockResolvedValue(null);

      await expect(
        authService.login({
          email: 'nobody@example.com',
          password: 'Password123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
