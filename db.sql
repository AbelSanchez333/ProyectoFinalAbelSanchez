
IF DB_ID('EventApp') IS NULL
BEGIN
  CREATE DATABASE EventApp;
END
GO

USE EventApp;
GO

-- 2) Usuarios
IF OBJECT_ID('dbo.Users', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Users (
    UserId INT IDENTITY(1,1) PRIMARY KEY,
    Name NVARCHAR(100) NOT NULL,
    Email NVARCHAR(256) NOT NULL UNIQUE,
    PasswordHash NVARCHAR(200) NOT NULL,
    Role VARCHAR(20) NOT NULL CONSTRAINT CK_Users_Role CHECK (Role IN ('admin','client')) DEFAULT 'client',
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
END
GO

-- 3) Eventos
IF OBJECT_ID('dbo.Events', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Events (
    EventId INT IDENTITY(1,1) PRIMARY KEY,
    Title NVARCHAR(200) NOT NULL,
    Description NVARCHAR(MAX) NULL,
    EventDate DATE NOT NULL,
    StartTime TIME(0) NULL,
    EndTime TIME(0) NULL,
    Location NVARCHAR(200) NOT NULL,
    CreatedByUserId INT NOT NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    IsPublished BIT NOT NULL DEFAULT 1,
    CONSTRAINT FK_Events_Users FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(UserId)
  );
  CREATE INDEX IX_Events_EventDate ON dbo.Events(EventDate);
END
GO

-- 4) Suscripciones
IF OBJECT_ID('dbo.Subscriptions', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Subscriptions (
    SubscriptionId INT IDENTITY(1,1) PRIMARY KEY,
    EventId INT NOT NULL,
    UserId INT NOT NULL,
    SubscribedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_Subscriptions_Events FOREIGN KEY (EventId) REFERENCES dbo.Events(EventId),
    CONSTRAINT FK_Subscriptions_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
    CONSTRAINT UQ_Subscriptions UNIQUE (EventId, UserId)
  );
  CREATE INDEX IX_Subscriptions_User ON dbo.Subscriptions(UserId);
  CREATE INDEX IX_Subscriptions_Event ON dbo.Subscriptions(EventId);
END
GO
